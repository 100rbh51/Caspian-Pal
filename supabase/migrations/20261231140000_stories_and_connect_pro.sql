-- Stories and Connect for Caspian Pal.
--
-- 1. Who sees a story. One rule, used by stories, story likes and story views:
--    * you always see your own stories;
--    * a public account's active stories: any signed-in member;
--    * a private account's active stories: only its approved followers and the people it follows;
--    * never across a block (either way, either kind of block), never if the owner hid their
--      stories from you, and close friends stories only for close friends.
--    Liking a story (a heart in story_reactions) and marking it viewed now need that same rule, so
--    nobody can like or mark a story they could not open. Owners no longer see likes and views from
--    people they are blocked with. Signed-out visitors have no access to any of these tables.
-- 2. Story replies in direct messages: a message can point at the story it answers (story_id, and
--    story_kind 'reply' or 'reaction'). It is kept only when the story belongs to the person you
--    write to and you may see it; otherwise the message is sent as plain text. It never changes later.
-- 3. A home city on profiles (optional, up to 60 characters).
-- 4. get_suggested_travelers(p_limit, p_focus): up to p_limit (default 18, at most 50) people you don't
--    follow or haven't asked to follow, each with at least one reason: mutual connections, shared travel
--    interests, the same home city (the profile's city, or the departure city of their latest trip),
--    an upcoming trip or recent posts, following you, or joining in the last two weeks. Private accounts
--    show no city or interests. p_focus 'interests' or 'nearby' keeps only that reason.
-- 5. search_people_connect(p_query, p_limit): people by @username, name, city or interest, with % and _
--    taken literally. Private accounts match by name and @username only. Each row says whether the
--    person takes messages at all (the chat itself applies the finer rules).
--
-- Run after 20261231130000_home_travel_social.sql. Safe to run more than once.

-- ---------------------------------------------------------------------------
-- 1. Story visibility
-- ---------------------------------------------------------------------------

create or replace function public.caspian_story_visible(p_owner uuid, p_expires_at timestamptz, p_close_friends boolean)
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
        p_expires_at > now()
        and not public.caspian_blocked_with_me(p_owner)
        and exists (
          select 1
          from public.profiles o
          where o.id = p_owner
            and (
              not coalesce(o.is_private, false)
              or exists (
                select 1 from public.follows f
                where f.follower_id = auth.uid() and f.following_id = p_owner and f.status = 'accepted'
              )
              or exists (
                select 1 from public.follows f
                where f.follower_id = p_owner and f.following_id = auth.uid() and f.status = 'accepted'
              )
            )
            and not coalesce((o.privacy_settings -> 'hide_story_from') ? auth.uid()::text, false)
            and (
              not coalesce(p_close_friends, false)
              or coalesce(o.close_friends @> array[auth.uid()], false)
              or exists (
                select 1 from public.close_friends cf
                where cf.user_id = p_owner and cf.close_friend_id = auth.uid()
              )
            )
        )
      )
    );
$$;

-- An active story you may open (or one of your own).
create or replace function public.caspian_can_view_story(p_story_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select exists (
    select 1
    from public.stories s
    where s.id = p_story_id
      and public.caspian_story_visible(s.user_id, s.expires_at, s.is_close_friends)
  );
$$;

revoke all on function public.caspian_story_visible(uuid, timestamptz, boolean) from public, anon;
revoke all on function public.caspian_can_view_story(uuid) from public, anon;
grant execute on function public.caspian_story_visible(uuid, timestamptz, boolean) to authenticated;
grant execute on function public.caspian_can_view_story(uuid) to authenticated;

drop policy if exists "Authenticated users can read active stories" on public.stories;
create policy "Authenticated users can read active stories"
  on public.stories for select to authenticated
  using (public.caspian_story_visible(user_id, expires_at, is_close_friends));

drop policy if exists "Users can mark active stories viewed" on public.story_views;
create policy "Users can mark active stories viewed"
  on public.story_views for insert to authenticated
  with check (user_id = auth.uid() and public.caspian_can_view_story(story_id));

drop policy if exists "Story owners see who viewed" on public.story_views;
create policy "Story owners see who viewed"
  on public.story_views for select to authenticated
  using (
    exists (select 1 from public.stories s where s.id = story_views.story_id and s.user_id = auth.uid())
    and not public.caspian_blocked_with_me(story_views.user_id)
  );

drop policy if exists "Users can react to active stories" on public.story_reactions;
create policy "Users can react to active stories"
  on public.story_reactions for insert to authenticated
  with check (user_id = auth.uid() and public.caspian_can_view_story(story_id));

drop policy if exists "Users can update their own story reactions" on public.story_reactions;
create policy "Users can update their own story reactions"
  on public.story_reactions for update to authenticated
  using (user_id = auth.uid())
  with check (user_id = auth.uid() and public.caspian_can_view_story(story_id));

drop policy if exists "Story owners see who liked" on public.story_reactions;
create policy "Story owners see who liked"
  on public.story_reactions for select to authenticated
  using (
    exists (select 1 from public.stories s where s.id = story_reactions.story_id and s.user_id = auth.uid())
    and not public.caspian_blocked_with_me(story_reactions.user_id)
  );

revoke all on public.stories, public.story_views, public.story_reactions from anon;

-- ---------------------------------------------------------------------------
-- 2. Story replies in direct messages
-- ---------------------------------------------------------------------------

alter table public.direct_messages
  add column if not exists story_id uuid,
  add column if not exists story_kind text;

alter table public.direct_messages drop constraint if exists direct_messages_story_ref_check;
alter table public.direct_messages add constraint direct_messages_story_ref_check check (
  (story_id is null and story_kind is null)
  or (story_id is not null and story_kind in ('reply', 'reaction'))
);

create index if not exists direct_messages_story_idx
  on public.direct_messages (story_id)
  where story_id is not null;

create or replace function public.caspian_prepare_story_reply()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  -- What a message answers never changes after it is sent.
  if tg_op = 'UPDATE' then
    new.story_id := old.story_id;
    new.story_kind := old.story_kind;
    return new;
  end if;
  if new.story_id is null then
    new.story_kind := null;
    return new;
  end if;
  if new.story_kind is null or new.story_kind not in ('reply', 'reaction') then
    new.story_kind := 'reply';
  end if;
  -- Only a story of the person you are writing to, and one you may see, is kept.
  if not exists (select 1 from public.stories s where s.id = new.story_id and s.user_id = new.recipient_id)
    or not public.caspian_can_view_story(new.story_id) then
    new.story_id := null;
    new.story_kind := null;
  end if;
  return new;
end;
$$;

revoke all on function public.caspian_prepare_story_reply() from public, anon, authenticated;

drop trigger if exists direct_messages_story_ref on public.direct_messages;
create trigger direct_messages_story_ref
  before insert or update of story_id, story_kind on public.direct_messages
  for each row execute function public.caspian_prepare_story_reply();

-- ---------------------------------------------------------------------------
-- 3. Home city
-- ---------------------------------------------------------------------------

alter table public.profiles add column if not exists city text;
alter table public.profiles drop constraint if exists profiles_city_check;
alter table public.profiles add constraint profiles_city_check
  check (city is null or char_length(btrim(city)) between 1 and 60);

-- ---------------------------------------------------------------------------
-- 4. Suggested travellers
-- ---------------------------------------------------------------------------

drop function if exists public.get_suggested_travelers(integer);
drop function if exists public.get_suggested_travelers(integer, text);

create or replace function public.get_suggested_travelers(p_limit integer default 18, p_focus text default null)
returns table (
  id uuid,
  full_name text,
  username text,
  avatar_url text,
  is_private boolean,
  is_verified boolean,
  city text,
  mutual_count integer,
  shared_interests text[],
  same_city boolean,
  active_traveler boolean,
  follows_you boolean,
  is_new boolean
)
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  with me as (
    select
      p.id,
      p.blocked_users,
      array(
        select distinct lower(btrim(x))
        from unnest(coalesce(p.travel_interests, '{}'::text[])) x
        where btrim(x) <> ''
      ) as interests,
      lower(btrim(coalesce(
        nullif(btrim(p.city), ''),
        (select nullif(btrim(t.origin_city), '') from public.trips t
          where t.creator_id = p.id and nullif(btrim(t.origin_city), '') is not null
          order by t.created_at desc limit 1)
      ))) as base
    from public.profiles p
    where p.id = auth.uid()
  ),
  i_follow as (
    select f.following_id as person from public.follows f
    where f.follower_id = auth.uid() and f.status = 'accepted'
  ),
  asked as (
    select f.following_id as person from public.follows f where f.follower_id = auth.uid()
  ),
  follows_me as (
    select f.follower_id as person from public.follows f
    where f.following_id = auth.uid() and f.status = 'accepted'
  ),
  candidates as (
    select
      c.*,
      coalesce(c.is_private, false) as priv,
      coalesce(
        nullif(btrim(c.city), ''),
        (select nullif(btrim(t.origin_city), '') from public.trips t
          where t.creator_id = c.id and nullif(btrim(t.origin_city), '') is not null
          order by t.created_at desc limit 1)
      ) as home
    from public.profiles c
    cross join me
    where c.id <> me.id
      and nullif(btrim(c.username), '') is not null
      and not exists (select 1 from asked a where a.person = c.id)
      and coalesce(c.privacy_settings ->> 'account_suggestions', 'true') <> 'false'
      and not coalesce(me.blocked_users @> array[c.id], false)
      and not coalesce(c.blocked_users @> array[me.id], false)
      and not exists (
        select 1 from public.blocked_users b
        where (b.user_id = me.id and b.blocked_user_id = c.id)
           or (b.user_id = c.id and b.blocked_user_id = me.id)
      )
  ),
  signals as (
    select
      c.id,
      c.full_name,
      c.username,
      c.avatar_url,
      c.priv,
      coalesce(c.is_verified, false) as verified,
      c.created_at,
      case when c.priv then null else c.home end as city,
      (
        select count(*)::integer from public.follows f
        where f.following_id = c.id and f.status = 'accepted'
          and exists (select 1 from i_follow i where i.person = f.follower_id)
      ) as mutual_count,
      case when c.priv then '{}'::text[] else array(
        select min(btrim(x))
        from unnest(coalesce(c.travel_interests, '{}'::text[])) x
        where lower(btrim(x)) = any(coalesce((select m.interests from me m), '{}'::text[]))
        group by lower(btrim(x))
        order by 1
      ) end as shared_interests,
      (not c.priv and c.home is not null and lower(btrim(c.home)) = (select m.base from me m)) as same_city,
      (not c.priv and (
        exists (
          select 1 from public.trips t
          where t.creator_id = c.id
            and t.end_date >= current_date
            and t.status in ('Planning', 'Companions Locked')
            and coalesce(c.privacy_settings ->> 'trips_private', 'false') <> 'true'
        )
        or exists (select 1 from public.posts p where p.user_id = c.id and p.created_at > now() - interval '14 days')
        or exists (select 1 from public.reels r where r.user_id = c.id and r.created_at > now() - interval '14 days')
      )) as active_traveler,
      exists (select 1 from follows_me fm where fm.person = c.id) as follows_you,
      (c.created_at > now() - interval '14 days') as is_new
    from candidates c
  )
  select
    s.id, s.full_name, s.username, s.avatar_url, s.priv, s.verified, s.city, s.mutual_count,
    s.shared_interests, s.same_city, s.active_traveler, s.follows_you, s.is_new
  from signals s
  where (
      s.mutual_count > 0 or cardinality(s.shared_interests) > 0 or s.same_city
      or s.active_traveler or s.follows_you or s.is_new
    )
    and (p_focus is distinct from 'interests' or cardinality(s.shared_interests) > 0)
    and (p_focus is distinct from 'nearby' or s.same_city)
  order by
    least(s.mutual_count, 5) * 3.0
      + least(cardinality(s.shared_interests), 4) * 2.0
      + case when s.same_city then 2.5 else 0 end
      + case when s.follows_you then 2.5 else 0 end
      + case when s.active_traveler then 1.5 else 0 end
      + case when s.is_new then 0.5 else 0 end
      + case when s.verified then 0.3 else 0 end desc,
    s.created_at desc,
    s.id
  limit greatest(1, least(coalesce(p_limit, 18), 50));
$$;

revoke all on function public.get_suggested_travelers(integer, text) from public, anon;
grant execute on function public.get_suggested_travelers(integer, text) to authenticated;

-- ---------------------------------------------------------------------------
-- 5. People search
-- ---------------------------------------------------------------------------

drop function if exists public.search_people_connect(text, integer);

create or replace function public.search_people_connect(p_query text, p_limit integer default 25)
returns table (
  id uuid,
  full_name text,
  username text,
  avatar_url text,
  is_private boolean,
  is_verified boolean,
  city text,
  interests text[],
  matched text,
  follows_you boolean,
  messages_open boolean
)
language sql
stable
security invoker
set search_path = public, pg_temp
as $$
  with q as (
    select lower(btrim(regexp_replace(coalesce(p_query, ''), '^[@#]+', ''))) as term
  ),
  pat as (
    -- % and _ (and the escape character itself) match only themselves.
    select
      term,
      replace(replace(replace(term, '\', '\\'), '%', '\%'), '_', '\_') as lit
    from q
    where char_length(term) between 1 and 60
  ),
  found as (
    select
      p.id,
      p.full_name,
      p.username,
      p.avatar_url,
      coalesce(p.is_private, false) as priv,
      coalesce(p.is_verified, false) as verified,
      p.created_at,
      case when coalesce(p.is_private, false) then null else nullif(btrim(p.city), '') end as city,
      case when coalesce(p.is_private, false) then '{}'::text[]
        else coalesce(p.travel_interests, '{}'::text[]) end as tags,
      case
        when lower(p.username) = pat.term then 0
        when p.username ilike pat.lit || '%' escape '\' then 1
        when p.full_name ilike pat.lit || '%' escape '\' or p.full_name ilike '% ' || pat.lit || '%' escape '\' then 2
        when p.username ilike '%' || pat.lit || '%' escape '\' or p.full_name ilike '%' || pat.lit || '%' escape '\' then 3
        when not coalesce(p.is_private, false) and p.city ilike '%' || pat.lit || '%' escape '\' then 4
        when not coalesce(p.is_private, false) and exists (
          select 1 from unnest(coalesce(p.travel_interests, '{}'::text[])) x
          where x ilike '%' || pat.lit || '%' escape '\'
        ) then 5
      end as rank,
      exists (
        select 1 from public.follows f where f.follower_id = auth.uid() and f.following_id = p.id
      ) as asked
    from public.profiles p
    cross join pat
    where auth.uid() is not null
      and p.id <> auth.uid()
      and nullif(btrim(p.username), '') is not null
      and not public.caspian_blocked_with_me(p.id)
  )
  select
    f.id, f.full_name, f.username, f.avatar_url, f.priv, f.verified, f.city, f.tags,
    case f.rank when 4 then 'city' when 5 then 'interest' when 2 then 'name' else 'username' end,
    exists (
      select 1 from public.follows x
      where x.follower_id = f.id and x.following_id = auth.uid() and x.status = 'accepted'
    ),
    coalesce(p.privacy_settings ->> 'who_can_message', 'everyone') <> 'no_one'
  from found f
  join public.profiles p on p.id = f.id
  where f.rank is not null
    and (f.asked or coalesce(p.privacy_settings ->> 'account_suggestions', 'true') <> 'false')
  order by f.rank, f.asked desc, f.username
  limit greatest(1, least(coalesce(p_limit, 25), 50));
$$;

revoke all on function public.search_people_connect(text, integer) from public, anon;
grant execute on function public.search_people_connect(text, integer) to authenticated;

notify pgrst, 'reload schema';
