-- Search and travel discovery, and the @username rules.
--
--   1. @username: unique, and 3 to 20 lowercase letters, numbers or underscores. The live database
--      already has both rules; this records them so a database built from these migrations matches.
--      A username sent with sign-up is kept inside the rule (otherwise member_<id> is used).
--   2. Hashtags keep the vowel signs of Hindi and other Indian scripts, so #मनाली stays whole.
--   3. Indexes for Explore and typed search.
--   4. get_explore_grid(chip, limit, offset): the Explore grid of Reels and posts, For You or one
--      topic chip, ranked.
--   5. search_caspian(query, limit): one typed search across accounts, trips, places, Reels, posts,
--      tags and audio. An empty query returns trending destinations and hashtags instead.
--
-- Both functions run with the caller's rights, so row-level security still decides what each
-- member can see (private accounts, followers-only Reels, blocks). On top of that they leave out
-- blocked accounts, creators you muted, Reels you marked Not interested, and creators who turned
-- off account suggestions unless you follow them.
--
-- Safe to run more than once.

-- ---------------------------------------------------------------------------
-- 1. @username rules
-- ---------------------------------------------------------------------------

do $$
begin
  if exists (
    select 1 from information_schema.columns
    where table_schema = 'public' and table_name = 'profiles' and column_name = 'username' and is_nullable = 'YES'
  ) and not exists (select 1 from public.profiles where username is null) then
    alter table public.profiles alter column username set not null;
  end if;

  if not exists (
    select 1 from pg_constraint where conrelid = 'public.profiles'::regclass and conname = 'profiles_username_key'
  ) then
    alter table public.profiles add constraint profiles_username_key unique (username);
  end if;

  if not exists (
    select 1 from pg_constraint where conrelid = 'public.profiles'::regclass and conname = 'profiles_username_check'
  ) then
    if exists (select 1 from public.profiles where username !~ '^[a-z0-9_]{3,20}$') then
      -- Older usernames stay as they are; every new or changed one must follow the rule.
      alter table public.profiles add constraint profiles_username_check check (username ~ '^[a-z0-9_]{3,20}$') not valid;
    else
      alter table public.profiles add constraint profiles_username_check check (username ~ '^[a-z0-9_]{3,20}$');
    end if;
  end if;
end
$$;

-- New accounts: a username sent with sign-up is cleaned to the rule. If it is too short, or someone
-- already has it, the account starts as member_<first 12 characters of its id> and picks a username
-- during onboarding.
create or replace function public.caspian_sync_auth_profile()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  profile_username text;
begin
  profile_username := left(trim(both '_' from regexp_replace(
    lower(coalesce(new.raw_user_meta_data ->> 'username', '')),
    '[^a-z0-9_]+',
    '_',
    'g'
  )), 20);

  if profile_username !~ '^[a-z0-9_]{3,20}$'
     or exists (select 1 from public.profiles p where p.username = profile_username and p.id <> new.id) then
    profile_username := 'member_' || left(replace(new.id::text, '-', ''), 12);
  end if;

  insert into public.profiles (id, username, full_name, avatar_url)
  values (
    new.id,
    profile_username,
    coalesce(
      nullif(new.raw_user_meta_data ->> 'name', ''),
      nullif(new.raw_user_meta_data ->> 'full_name', '')
    ),
    coalesce(
      nullif(new.raw_user_meta_data ->> 'avatar_url', ''),
      nullif(new.raw_user_meta_data ->> 'picture', '')
    )
  )
  on conflict (id) do update
    set username = coalesce(nullif(public.profiles.username, ''), excluded.username),
        full_name = coalesce(public.profiles.full_name, excluded.full_name),
        avatar_url = coalesce(public.profiles.avatar_url, excluded.avatar_url);

  return new;
end;
$$;

-- ---------------------------------------------------------------------------
-- 2. Hashtags in any script
-- ---------------------------------------------------------------------------
-- A tag is letters and numbers of any script and underscores, plus what Indian scripts need inside
-- a word: their vowel signs and other marks (U+0900 to U+0DFF, without the danda full stops U+0964
-- and U+0965), combining accents (U+0300 to U+036F) and the zero-width joiners. The app parses tags
-- the same way.

-- The #tags written in a text: lowercase, without '#', each once, in order, at most 30.
create or replace function public.caspian_text_hashtags(p_text text)
returns text[]
language sql
immutable
set search_path = pg_catalog, pg_temp
as $$
  select coalesce(array_agg(tags.tag order by tags.first_at), '{}'::text[])
  from (
    select lower(found.match[1]) as tag, min(found.position) as first_at
    from regexp_matches(
      coalesce(p_text, ''),
      '#([[:alnum:]_\u0300-\u036f\u0900-\u0963\u0966-\u0dff\u200c\u200d]{1,50})',
      'g'
    ) with ordinality as found(match, position)
    group by lower(found.match[1])
    order by min(found.position)
    limit 30
  ) tags;
$$;

-- A Reel's tags: the ones given with it, then the ones in its caption.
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
      from regexp_matches(
        coalesce(p_caption, ''),
        '#([[:alnum:]_\u0300-\u036f\u0900-\u0963\u0966-\u0dff\u200c\u200d]{1,50})',
        'g'
      ) with ordinality as found(match, position)
    ) all_tags
    where all_tags.tag ~ '^[[:alnum:]_\u0300-\u036f\u0900-\u0963\u0966-\u0dff\u200c\u200d]{1,50}$'
    group by all_tags.tag
    order by min(all_tags.position)
    limit 30
  ) picked;
$$;

-- Every tag of a post or Reel: its stored tags (Reels) and the ones in its caption, each once.
create or replace function public.caspian_item_tags(p_tags text[], p_caption text)
returns text[]
language sql
immutable
set search_path = public, pg_temp
as $$
  select coalesce(array_agg(distinct tag), '{}'::text[])
  from unnest(coalesce(p_tags, '{}'::text[]) || public.caspian_text_hashtags(p_caption)) as tag
  where tag <> '';
$$;

-- Typed text for LIKE: '%', '_' and '\' match only themselves.
create or replace function public.caspian_like_escape(p_text text)
returns text
language sql
immutable
set search_path = pg_catalog, pg_temp
as $$
  select replace(replace(replace(coalesce(p_text, ''), '\', '\\'), '%', '\%'), '_', '\_');
$$;

-- ---------------------------------------------------------------------------
-- 3. Indexes
-- ---------------------------------------------------------------------------

create index if not exists profiles_username_search_idx on public.profiles (lower(username)) where username is not null;
create index if not exists profiles_username_prefix_idx on public.profiles (lower(username) text_pattern_ops);
create index if not exists profiles_full_name_search_idx on public.profiles (lower(full_name) text_pattern_ops) where full_name is not null;
create index if not exists trips_destination_search_idx on public.trips (lower(destination));
create index if not exists trips_destination_prefix_idx on public.trips (lower(destination) text_pattern_ops);
create index if not exists trips_title_search_idx on public.trips (lower(title) text_pattern_ops);
create index if not exists trips_status_end_idx on public.trips (status, end_date);
create index if not exists posts_created_at_idx on public.posts (created_at desc);
create index if not exists reels_category_topic_created_idx on public.reels (category, topic, created_at desc);
create index if not exists reels_hashtags_idx on public.reels using gin (hashtags);

-- ---------------------------------------------------------------------------
-- 4. Explore grid
-- ---------------------------------------------------------------------------

-- What an Explore chip covers: Reel categories, words (whole words, plural and -ing forms too, and
-- hashtags that start with one), and for Travel anything with a place on it. Unknown chips are For You.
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
      ('travel', array['travel'], array['travel', 'travelling', 'traveling', 'traveller', 'traveler', 'trip', 'vacation', 'holiday',
        'journey', 'destination', 'wanderlust', 'explore', 'exploring', 'tour', 'getaway', 'backpacking'], true),
      ('mountains', '{}'::text[], array['mountain', 'hill', 'himalaya', 'himalayan', 'manali', 'shimla', 'spiti', 'ladakh', 'leh',
        'snow', 'peak', 'valley', 'kasol', 'mussoorie', 'darjeeling', 'sikkim', 'kashmir', 'gulmarg', 'auli'], false),
      ('beach', '{}'::text[], array['beach', 'goa', 'sea', 'ocean', 'coast', 'island', 'gokarna', 'varkala', 'andaman',
        'pondicherry', 'puducherry', 'surf', 'shore'], false),
      ('trekking', '{}'::text[], array['trek', 'trekking', 'trekker', 'hike', 'hiking', 'hiker', 'trail', 'summit',
        'kedarkantha', 'triund', 'hampta', 'basecamp'], false),
      ('road trips', '{}'::text[], array['road trip', 'roadtrip', 'drive', 'driving', 'highway', 'bike trip', 'biking',
        'motorcycle', 'ride', 'riding'], false),
      ('food & culture', '{}'::text[], array['food', 'foodie', 'street food', 'cafe', 'thali', 'restaurant', 'cuisine', 'recipe',
        'culture', 'cultural', 'heritage', 'festival', 'tradition', 'traditional', 'fort', 'palace', 'museum', 'monument',
        'temple', 'market', 'bazaar', 'folk', 'chai', 'biryani', 'momo', 'dosa', 'chaat', 'dhaba'], false),
      ('solo travel', '{}'::text[], array['solo', 'solotravel', 'solotrip', 'solo trip', 'alone', 'solo traveller'], false),
      ('educational', array['educational'], array['learn', 'learning', 'lesson', 'tutorial', 'guide', 'tips', 'explained',
        'history', 'facts', 'how to', 'education', 'educational', 'study'], false),
      ('tech', array['tech'], array['tech', 'technology', 'gadget', 'phone', 'camera', 'drone', 'laptop', 'app', 'coding',
        'software', 'setup', 'gear'], false)
    ) as c(key, categories, terms, any_place)
      on c.key = case w.wanted
        when 'road trip' then 'road trips'
        when 'food' then 'food & culture'
        when 'food and culture' then 'food & culture'
        when 'solo' then 'solo travel'
        else w.wanted
      end
  )
  select key, categories, terms, any_place,
         case when cardinality(terms) = 0 then null
              else '(^|[^[:alnum:]_])(' || array_to_string(terms, '|') || ')(s|es|ing)?($|[^[:alnum:]_])' end
  from picked;
$$;

create or replace function public.get_explore_grid(p_chip text default 'For You', p_limit integer default 30, p_offset integer default 0)
returns table (
  kind text,
  id uuid,
  user_id uuid,
  username text,
  avatar_url text,
  is_verified boolean,
  caption text,
  location text,
  media_type text,
  media_paths text[],
  video_path text,
  cover_path text,
  category text,
  topic text,
  hashtags text[],
  audio_name text,
  audio_artist text,
  is_original_audio boolean,
  likes_count integer,
  comments_count integer,
  views_count bigint,
  created_at timestamptz,
  score double precision
)
language sql
stable
set search_path = public, pg_temp
as $$
  with viewer as (
    select me.id,
           coalesce(p.muted_users, '{}'::uuid[]) || coalesce((
             select array_agg(f.creator_id) from public.reel_feedback f
             where f.user_id = me.id and f.feedback_type = 'mute_creator' and f.creator_id is not null
           ), '{}'::uuid[]) as muted,
           coalesce((
             select array_agg(f.reel_id) from public.reel_feedback f
             where f.user_id = me.id and f.feedback_type = 'not_interested'
           ), '{}'::uuid[]) as not_interested,
           coalesce((
             select array_agg(f.following_id) from public.follows f
             where f.follower_id = me.id and f.status = 'accepted'
           ), '{}'::uuid[]) as followed,
           coalesce((select pr.hidden_categories from public.user_reel_preferences pr where pr.user_id = me.id), '{}'::text[]) as hidden,
           coalesce(p.travel_interests, '{}'::text[]) as interests,
           coalesce(p.visited_places, '{}'::text[]) as places
    from (select auth.uid() as id) me
    left join public.profiles p on p.id = me.id
    where me.id is not null
  ),
  chip as (
    select * from public.caspian_explore_chip(p_chip)
  ),
  items as (
    select 'post'::text as kind, p.id, p.user_id,
           coalesce(o.username, p.username) as username, coalesce(o.avatar_url, p.avatar_url) as avatar_url,
           coalesce(o.is_verified, false) as is_verified, coalesce(o.is_private, false) as owner_private, o.privacy_settings,
           p.caption, p.location, null::text as media_type, p.media_paths, null::text as video_path, null::text as cover_path,
           null::text as category, null::text as topic, public.caspian_text_hashtags(p.caption) as hashtags,
           null::text as audio_name, null::text as audio_artist, null::boolean as is_original_audio,
           coalesce(p.likes_count, 0) as likes_count, coalesce(p.comments_count, 0) as comments_count, 0::bigint as views_count,
           p.created_at
    from (select * from public.posts order by created_at desc limit 600) p
    left join public.profiles o on o.id = p.user_id
    where cardinality(coalesce(p.media_paths, '{}'::text[])) > 0
    union all
    select 'reel'::text, r.id, r.user_id,
           coalesce(o.username, r.username), coalesce(o.avatar_url, r.avatar_url),
           coalesce(o.is_verified, false), coalesce(o.is_private, false), o.privacy_settings,
           r.caption, r.location, r.media_type, r.media_paths, r.video_path, r.cover_path,
           r.category, r.topic, public.caspian_item_tags(r.hashtags, r.caption),
           r.audio_name, r.audio_artist, coalesce(r.is_original_audio, false),
           coalesce(r.likes_count, 0), coalesce(r.comments_count, 0), coalesce(r.views_count, 0)::bigint,
           r.created_at
    from (select * from public.reels order by created_at desc limit 600) r
    left join public.profiles o on o.id = r.user_id
  ),
  allowed as (
    select i.*,
           lower(concat_ws(' ', i.caption, i.location, i.topic,
             case when i.is_original_audio is false then i.audio_name end)) as words
    from items i
    cross join viewer v
    cross join chip c
    where not (i.user_id = any (v.muted))
      and not (i.kind = 'reel' and i.id = any (v.not_interested))
      and (i.user_id = v.id or not i.owner_private or i.user_id = any (v.followed))
      and (i.user_id = v.id or i.user_id = any (v.followed)
           or coalesce(i.privacy_settings ->> 'account_suggestions', 'true') <> 'false')
      and not public.caspian_blocked_with_me(i.user_id)
      and (i.category is null or not (i.category = any (v.hidden)) or i.category = any (c.categories))
  ),
  chosen as (
    select a.*
    from allowed a
    cross join chip c
    where c.key = 'for you'
       or a.category = any (c.categories)
       or lower(coalesce(a.topic, '')) = c.key
       or a.words ~ c.pattern
       or exists (
         select 1 from unnest(a.hashtags) as t(tag), unnest(c.terms) as term(word)
         where char_length(term.word) >= 3 and t.tag like replace(term.word, ' ', '') || '%'
       )
       or (c.any_place and nullif(btrim(coalesce(a.location, '')), '') is not null)
  ),
  scored as (
    select ch.*,
           ln(1 + ch.likes_count + ch.comments_count + ch.views_count / 10.0) * 1.6
           + 8 * exp(-least(greatest(extract(epoch from (now() - ch.created_at)), 0) / 86400.0, 365) / 14)
           + case when ch.user_id = any (v.followed) then 1.5 else 0 end
           + case when exists (
               select 1 from unnest(v.interests) as interest(name)
               where char_length(interest.name) >= 3 and position(lower(interest.name) in ch.words) > 0
             ) then 2 else 0 end
           + case when exists (
               select 1 from unnest(v.places) as place(name)
               where char_length(place.name) >= 3 and position(lower(place.name) in lower(coalesce(ch.location, ''))) > 0
             ) then 1.5 else 0 end
           - case when ch.user_id = v.id then 3 else 0 end as base
    from chosen ch
    cross join viewer v
  ),
  ranked as (
    select s.*, s.base - 0.8 * (row_number() over (partition by s.user_id order by s.base desc, s.created_at desc) - 1) as final
    from scored s
  )
  select ranked.kind, ranked.id, ranked.user_id, ranked.username, ranked.avatar_url, ranked.is_verified,
         ranked.caption, ranked.location, ranked.media_type, ranked.media_paths, ranked.video_path, ranked.cover_path,
         ranked.category, ranked.topic, ranked.hashtags, ranked.audio_name, ranked.audio_artist, ranked.is_original_audio,
         ranked.likes_count, ranked.comments_count, ranked.views_count, ranked.created_at,
         round(ranked.final::numeric, 4)::double precision
  from ranked
  order by ranked.final desc, ranked.created_at desc, ranked.id
  limit least(greatest(coalesce(p_limit, 30), 1), 60)
  offset least(greatest(coalesce(p_offset, 0), 0), 1200);
$$;

-- ---------------------------------------------------------------------------
-- 5. Typed search
-- ---------------------------------------------------------------------------
-- "@name" searches accounts only, "#tag" searches that tag (and tags starting with it), anything
-- else searches everything. A trip code (CP-TRIP-001) finds that trip whatever its stage; text
-- finds trips that are upcoming or under way.

create or replace function public.search_caspian(p_query text, p_limit integer default 20)
returns jsonb
language plpgsql
stable
set search_path = public, pg_temp
as $$
declare
  v_me uuid := auth.uid();
  v_raw text := left(btrim(coalesce(p_query, '')), 80);
  v_kind text;
  v_term text;
  v_limit integer := least(greatest(coalesce(p_limit, 20), 1), 50);
  v_like text;
  v_prefix text;
  v_muted uuid[];
  v_followed uuid[];
  v_not_interested uuid[];
  v_today date := public.caspian_today();
  v_result jsonb;
begin
  if v_me is null then
    return jsonb_build_object('query', v_raw, 'accounts', '[]'::jsonb, 'trips', '[]'::jsonb, 'places', '[]'::jsonb,
      'reels', '[]'::jsonb, 'posts', '[]'::jsonb, 'tags', '[]'::jsonb, 'audio', '[]'::jsonb);
  end if;

  v_kind := case when v_raw like '#%' then 'tag' when v_raw like '@%' then 'account' else 'all' end;
  v_term := lower(btrim(regexp_replace(v_raw, '^[#@]+', '')));
  v_like := '%' || public.caspian_like_escape(v_term) || '%';
  v_prefix := public.caspian_like_escape(v_term) || '%';

  select coalesce(p.muted_users, '{}'::uuid[]) into v_muted from public.profiles p where p.id = v_me;
  v_muted := coalesce(v_muted, '{}'::uuid[]) || coalesce((
    select array_agg(f.creator_id) from public.reel_feedback f
    where f.user_id = v_me and f.feedback_type = 'mute_creator' and f.creator_id is not null
  ), '{}'::uuid[]);
  v_followed := coalesce((
    select array_agg(f.following_id) from public.follows f where f.follower_id = v_me and f.status = 'accepted'
  ), '{}'::uuid[]);
  v_not_interested := coalesce((
    select array_agg(f.reel_id) from public.reel_feedback f where f.user_id = v_me and f.feedback_type = 'not_interested'
  ), '{}'::uuid[]);

  -- Nothing typed yet: where people are going and what they are tagging, over the last 30 days.
  if v_term = '' then
    select jsonb_build_object(
      'query', '',
      'trending_destinations', coalesce((
        select jsonb_agg(jsonb_build_object('name', d.name, 'trips', d.trips, 'posts', d.posts, 'reels', d.reels)
                         order by d.total desc, d.name)
        from (
          select mode() within group (order by x.name) as name,
                 count(*) filter (where x.src = 'trip') as trips,
                 count(*) filter (where x.src = 'post') as posts,
                 count(*) filter (where x.src = 'reel') as reels,
                 count(*) as total
          from (
            select btrim(t.destination) as name, 'trip' as src
            from public.trips t
            where t.status <> 'Trip Completed' and t.end_date >= v_today and not public.caspian_blocked_with_me(t.creator_id)
            union all
            select btrim(p.location), 'post' from public.posts p
            where p.created_at > now() - interval '30 days' and not (p.user_id = any (v_muted))
            union all
            select btrim(r.location), 'reel' from public.reels r
            where r.created_at > now() - interval '30 days' and not (r.user_id = any (v_muted))
          ) x
          where nullif(x.name, '') is not null
          group by lower(x.name)
          order by count(*) desc, lower(x.name)
          limit 8
        ) d
      ), '[]'::jsonb),
      'trending_tags', coalesce((
        select jsonb_agg(jsonb_build_object('tag', g.tag, 'count', g.n) order by g.n desc, g.tag)
        from (
          select t.tag, count(*) as n
          from (
            select r.id, unnest(public.caspian_item_tags(r.hashtags, r.caption)) as tag
            from public.reels r
            where r.created_at > now() - interval '30 days' and not (r.user_id = any (v_muted))
            union
            select p.id, unnest(public.caspian_text_hashtags(p.caption))
            from public.posts p
            where p.created_at > now() - interval '30 days' and p.caption like '%#%' and not (p.user_id = any (v_muted))
          ) t
          group by t.tag
          order by count(*) desc, t.tag
          limit 10
        ) g
      ), '[]'::jsonb)
    ) into v_result;
    return v_result;
  end if;

  with
  accounts as (
    select p.id, p.username, p.full_name, p.avatar_url, coalesce(p.is_private, false) as is_private,
           coalesce(p.is_verified, false) as is_verified, p.created_at, p.privacy_settings,
           (p.id = any (v_followed)) as following,
           exists (
             select 1 from public.follows f where f.follower_id = p.id and f.following_id = v_me and f.status = 'accepted'
           ) as follows_you,
           (not coalesce(p.is_private, false) or p.id = any (v_followed)) as open,
           p.bio, p.travel_interests, p.visited_places,
           case
             when lower(p.username) = v_term then 0
             when lower(p.username) like v_prefix then 1
             when lower(coalesce(p.full_name, '')) like v_prefix then 2
             when lower(p.username) like v_like or lower(coalesce(p.full_name, '')) like v_like then 3
             else 4
           end as rk
    from public.profiles p
    where v_kind <> 'tag'
      and p.id <> v_me
      and p.username is not null
      and not public.caspian_blocked_with_me(p.id)
      and (coalesce(p.privacy_settings ->> 'account_suggestions', 'true') <> 'false' or p.id = any (v_followed))
      and (
        lower(p.username) like v_like
        or lower(coalesce(p.full_name, '')) like v_like
        or (v_kind = 'all' and char_length(v_term) >= 3 and not coalesce(p.is_private, false) and (
          lower(coalesce(p.bio, '')) like v_like
          or exists (select 1 from unnest(coalesce(p.travel_interests, '{}'::text[])) as i(name) where lower(i.name) like v_like)
          or exists (select 1 from unnest(coalesce(p.visited_places, '{}'::text[])) as pl(name) where lower(pl.name) like v_like)
        ))
      )
  ),
  trips_found as (
    select t.id, t.trip_code, t.title, t.destination, t.origin_city, t.start_date, t.end_date, t.status,
           t.budget_per_person, t.max_companions, t.companions_count, t.gender_preference, t.verified_only, t.creator_id,
           h.username as host_username, h.full_name as host_full_name, h.avatar_url as host_avatar_url,
           coalesce(h.is_verified, false) as host_is_verified,
           case when upper(v_raw) = t.trip_code then 0 when lower(t.destination) like v_prefix then 1
                when lower(t.destination) like v_like then 2 else 3 end as rk
    from public.trips t
    left join public.profiles h on h.id = t.creator_id
    where v_kind = 'all'
      and not public.caspian_blocked_with_me(t.creator_id)
      and (
        upper(v_raw) = t.trip_code
        or (t.status <> 'Trip Completed' and t.end_date >= v_today and (
          lower(t.destination) like v_like
          or lower(t.title) like v_like
          or lower(coalesce(t.origin_city, '')) like v_like
        ))
      )
  ),
  place_rows as (
    select btrim(t.destination) as name, 'trip' as src
    from public.trips t
    where v_kind = 'all' and t.status <> 'Trip Completed' and t.end_date >= v_today
      and lower(t.destination) like v_like and not public.caspian_blocked_with_me(t.creator_id)
    union all
    select btrim(p.location), 'post' from public.posts p
    where v_kind = 'all' and lower(coalesce(p.location, '')) like v_like and not (p.user_id = any (v_muted))
      and not public.caspian_blocked_with_me(p.user_id)
    union all
    select btrim(r.location), 'reel' from public.reels r
    where v_kind = 'all' and lower(coalesce(r.location, '')) like v_like and not (r.user_id = any (v_muted))
      and not (r.id = any (v_not_interested)) and not public.caspian_blocked_with_me(r.user_id)
  ),
  places_found as (
    select mode() within group (order by pr.name) as name,
           count(*) filter (where pr.src = 'trip') as trips,
           count(*) filter (where pr.src = 'post') as posts,
           count(*) filter (where pr.src = 'reel') as reels,
           count(*) as total,
           case when lower(min(pr.name)) = v_term then 0 when lower(min(pr.name)) like v_prefix then 1 else 2 end as rk
    from place_rows pr
    where nullif(pr.name, '') is not null
    group by lower(pr.name)
  ),
  reels_found as (
    select r.id, r.user_id, coalesce(o.username, r.username) as username, coalesce(o.avatar_url, r.avatar_url) as avatar_url,
           coalesce(o.is_verified, false) as is_verified, r.caption, r.location, r.media_type, r.media_paths, r.video_path,
           r.cover_path, r.category, r.topic, tags.list as hashtags, r.audio_name, r.audio_artist,
           coalesce(r.is_original_audio, false) as is_original_audio, coalesce(r.likes_count, 0) as likes_count,
           coalesce(r.comments_count, 0) as comments_count, coalesce(r.views_count, 0)::bigint as views_count, r.created_at,
           case when v_term = any (tags.list) then 0 when lower(coalesce(r.location, '')) like v_like then 1
                when lower(coalesce(r.caption, '')) like v_like then 2 else 3 end as rk
    from (select * from public.reels order by created_at desc limit 2000) r
    left join public.profiles o on o.id = r.user_id
    cross join lateral (select public.caspian_item_tags(r.hashtags, r.caption) as list) tags
    where v_kind <> 'account'
      and not (r.user_id = any (v_muted))
      and not (r.id = any (v_not_interested))
      and not public.caspian_blocked_with_me(r.user_id)
      and (r.user_id = v_me or r.user_id = any (v_followed) or coalesce(o.privacy_settings ->> 'account_suggestions', 'true') <> 'false')
      and (
        v_term = any (tags.list)
        or (v_kind = 'tag' and exists (select 1 from unnest(tags.list) as t(tag) where t.tag like v_prefix))
        or (v_kind = 'all' and (
          lower(coalesce(r.caption, '')) like v_like
          or lower(coalesce(r.location, '')) like v_like
          or lower(coalesce(r.topic, '')) like v_like
          or r.category = v_term
          or exists (select 1 from unnest(tags.list) as t(tag) where t.tag like v_prefix)
          or (not coalesce(r.is_original_audio, false) and (
            lower(coalesce(r.audio_name, '')) like v_like or lower(coalesce(r.audio_artist, '')) like v_like
          ))
        ))
      )
  ),
  posts_found as (
    select p.id, p.user_id, coalesce(o.username, p.username) as username, coalesce(o.avatar_url, p.avatar_url) as avatar_url,
           coalesce(o.is_verified, false) as is_verified, p.caption, p.location, p.media_paths, tags.list as hashtags,
           coalesce(p.likes_count, 0) as likes_count, coalesce(p.comments_count, 0) as comments_count, p.created_at,
           case when v_term = any (tags.list) then 0 when lower(coalesce(p.location, '')) like v_like then 1 else 2 end as rk
    from (select * from public.posts order by created_at desc limit 2000) p
    left join public.profiles o on o.id = p.user_id
    cross join lateral (select public.caspian_text_hashtags(p.caption) as list) tags
    where v_kind <> 'account'
      and cardinality(coalesce(p.media_paths, '{}'::text[])) > 0
      and not (p.user_id = any (v_muted))
      and not public.caspian_blocked_with_me(p.user_id)
      and (p.user_id = v_me or p.user_id = any (v_followed) or coalesce(o.privacy_settings ->> 'account_suggestions', 'true') <> 'false')
      and (
        v_term = any (tags.list)
        or (v_kind = 'tag' and exists (select 1 from unnest(tags.list) as t(tag) where t.tag like v_prefix))
        or (v_kind = 'all' and (
          lower(coalesce(p.caption, '')) like v_like
          or lower(coalesce(p.location, '')) like v_like
        ))
      )
  ),
  tag_rows as (
    select r.id, 'reel' as src, t.tag
    from (select * from public.reels order by created_at desc limit 3000) r
    cross join lateral unnest(public.caspian_item_tags(r.hashtags, r.caption)) as t(tag)
    where v_kind <> 'account' and not (r.user_id = any (v_muted)) and not public.caspian_blocked_with_me(r.user_id)
      and t.tag like case when v_kind = 'tag' then v_prefix else v_like end
    union
    select p.id, 'post', t.tag
    from (select * from public.posts where caption like '%#%' order by created_at desc limit 3000) p
    cross join lateral unnest(public.caspian_text_hashtags(p.caption)) as t(tag)
    where v_kind <> 'account' and not (p.user_id = any (v_muted)) and not public.caspian_blocked_with_me(p.user_id)
      and t.tag like case when v_kind = 'tag' then v_prefix else v_like end
  ),
  tags_found as (
    select tr.tag, count(*) filter (where tr.src = 'reel') as reels, count(*) filter (where tr.src = 'post') as posts,
           count(*) as total
    from tag_rows tr
    group by tr.tag
  ),
  audio_found as (
    select mode() within group (order by btrim(r.audio_name)) as name,
           nullif(mode() within group (order by btrim(coalesce(r.audio_artist, ''))), '') as artist,
           count(*) as reels
    from public.reels r
    where v_kind = 'all'
      and not coalesce(r.is_original_audio, false)
      and nullif(btrim(coalesce(r.audio_name, '')), '') is not null
      and lower(btrim(r.audio_name)) <> 'original audio'
      and not (r.user_id = any (v_muted))
      and not public.caspian_blocked_with_me(r.user_id)
      and (lower(r.audio_name) like v_like or lower(coalesce(r.audio_artist, '')) like v_like)
    group by lower(btrim(r.audio_name)), lower(btrim(coalesce(r.audio_artist, '')))
  )
  select jsonb_build_object(
    'query', v_raw,
    'term', v_term,
    'kind', v_kind,
    'accounts', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', a.id, 'username', a.username, 'full_name', a.full_name, 'avatar_url', a.avatar_url,
        'is_private', a.is_private, 'is_verified', a.is_verified, 'created_at', a.created_at,
        'following', a.following, 'follows_you', a.follows_you,
        'bio', case when a.open then a.bio end,
        'travel_interests', case when a.open then coalesce(a.travel_interests, '{}'::text[]) else '{}'::text[] end,
        'visited_places', case when a.open then coalesce(a.visited_places, '{}'::text[]) else '{}'::text[] end,
        'privacy_settings', jsonb_build_object('who_can_message', coalesce(a.privacy_settings ->> 'who_can_message', 'everyone'))
      ) order by a.rk, a.following desc, a.is_verified desc, a.created_at desc)
      from (select * from accounts order by rk, following desc, is_verified desc, created_at desc limit v_limit) a
    ), '[]'::jsonb),
    'trips', coalesce((
      select jsonb_agg(to_jsonb(t) - 'rk' order by t.rk, t.start_date, t.trip_code)
      from (select * from trips_found order by rk, start_date, trip_code limit v_limit) t
    ), '[]'::jsonb),
    'places', coalesce((
      select jsonb_agg(jsonb_build_object('name', pl.name, 'trips', pl.trips, 'posts', pl.posts, 'reels', pl.reels)
                       order by pl.rk, pl.total desc, pl.name)
      from (select * from places_found order by rk, total desc, name limit 12) pl
    ), '[]'::jsonb),
    'reels', coalesce((
      select jsonb_agg(to_jsonb(r) - 'rk' order by r.rk, r.score desc, r.created_at desc)
      from (
        select rf.*, ln(1 + rf.likes_count + rf.comments_count + rf.views_count / 10.0)
                     + 4 * exp(-least(greatest(extract(epoch from (now() - rf.created_at)), 0) / 86400.0, 365) / 30) as score
        from reels_found rf
        order by rf.rk, score desc, rf.created_at desc
        limit v_limit
      ) r
    ), '[]'::jsonb),
    'posts', coalesce((
      select jsonb_agg(to_jsonb(p) - 'rk' order by p.rk, p.score desc, p.created_at desc)
      from (
        select pf.*, ln(1 + pf.likes_count + pf.comments_count)
                     + 4 * exp(-least(greatest(extract(epoch from (now() - pf.created_at)), 0) / 86400.0, 365) / 30) as score
        from posts_found pf
        order by pf.rk, score desc, pf.created_at desc
        limit v_limit
      ) p
    ), '[]'::jsonb),
    'tags', coalesce((
      select jsonb_agg(jsonb_build_object('tag', tg.tag, 'reels', tg.reels, 'posts', tg.posts, 'count', tg.total)
                       order by (tg.tag = v_term) desc, (tg.tag like v_prefix) desc, tg.total desc, tg.tag)
      from (select * from tags_found order by (tag = v_term) desc, (tag like v_prefix) desc, total desc, tag limit v_limit) tg
    ), '[]'::jsonb),
    'audio', coalesce((
      select jsonb_agg(jsonb_build_object('name', au.name, 'artist', au.artist, 'reels', au.reels) order by au.reels desc, au.name)
      from (select * from audio_found order by reels desc, name limit v_limit) au
    ), '[]'::jsonb),
    'counts', jsonb_build_object(
      'accounts', (select count(*) from accounts),
      'trips', (select count(*) from trips_found),
      'places', (select count(*) from places_found),
      'reels', (select count(*) from reels_found),
      'posts', (select count(*) from posts_found),
      'tags', (select count(*) from tags_found),
      'audio', (select count(*) from audio_found)
    )
  ) into v_result;

  return v_result;
end;
$$;

-- ---------------------------------------------------------------------------
-- Who can call what
-- ---------------------------------------------------------------------------

revoke all on function public.get_explore_grid(text, integer, integer) from public, anon;
revoke all on function public.search_caspian(text, integer) from public, anon;
grant execute on function public.get_explore_grid(text, integer, integer) to authenticated;
grant execute on function public.search_caspian(text, integer) to authenticated;
grant execute on function public.caspian_text_hashtags(text) to authenticated;
grant execute on function public.caspian_item_tags(text[], text) to authenticated;
grant execute on function public.caspian_like_escape(text) to authenticated;
grant execute on function public.caspian_explore_chip(text) to authenticated;
