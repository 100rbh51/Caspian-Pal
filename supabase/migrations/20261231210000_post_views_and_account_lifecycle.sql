-- Post views and insights, and the account lifecycle (deactivate, delete after 45 days).
--
-- 1. Lifecycle columns on profiles: account_status ('active' | 'deactivated' | 'pending_deletion'),
--    when and why. Only the functions below change them (guard trigger).
-- 2. caspian_account_active(id) and caspian_recent_auth(): the helpers everything else uses.
--    "Recent auth" reads the sign-in times Supabase puts in the session token (amr), so the
--    server itself refuses to deactivate or delete an account without a fresh "Verify it's you".
-- 3. Hidden accounts: deactivated and pending-deletion accounts drop out of profiles, posts, Reels,
--    stories, comments, trips (for non-members), suggestions, mentions and new messages for
--    everyone but themselves. caspian_account_states(ids) lets lists show "Deactivated account"
--    or "Deleted account" in place of a person who is hidden.
-- 4. caspian_deactivate_account, caspian_request_account_deletion (now + 45 days),
--    caspian_reactivate_account (on sign-in) and caspian_cancel_account_deletion.
-- 5. purge_expired_deleted_accounts(): deletes accounts whose 45 days are up, every day through
--    pg_cron where it is available, with a log of each run.
-- 6. record_post_view(post): one view per member per post, never the author's own.
--    get_post_insights(post) and get_post_likers(post): for the author only.
-- 7. ID checks can come from a document shared out of DigiLocker (source 'digilocker_document'),
--    reviewed by the team like the ID and selfie check. The review queue shows the source.
--
-- Safe to run more than once.

-- ---------------------------------------------------------------------------------------------
-- 1. Lifecycle columns and their guard
-- ---------------------------------------------------------------------------------------------

alter table public.profiles add column if not exists account_status text not null default 'active';
alter table public.profiles add column if not exists deactivated_at timestamptz;
alter table public.profiles add column if not exists deactivation_reason text;
alter table public.profiles add column if not exists deletion_requested_at timestamptz;
alter table public.profiles add column if not exists deletion_scheduled_for timestamptz;
alter table public.profiles add column if not exists deletion_reason text;

do $$
begin
  if not exists (select 1 from pg_constraint where conrelid = 'public.profiles'::regclass and conname = 'profiles_account_status_check') then
    alter table public.profiles add constraint profiles_account_status_check
      check (account_status in ('active', 'deactivated', 'pending_deletion'));
  end if;
  if not exists (select 1 from pg_constraint where conrelid = 'public.profiles'::regclass and conname = 'profiles_lifecycle_reason_length') then
    alter table public.profiles add constraint profiles_lifecycle_reason_length
      check (char_length(coalesce(deactivation_reason, '')) <= 500 and char_length(coalesce(deletion_reason, '')) <= 500);
  end if;
  if not exists (select 1 from pg_constraint where conrelid = 'public.profiles'::regclass and conname = 'profiles_deletion_date_check') then
    alter table public.profiles add constraint profiles_deletion_date_check
      check (account_status <> 'pending_deletion' or deletion_scheduled_for is not null);
  end if;
end;
$$;

create index if not exists profiles_inactive_idx on public.profiles (id) where account_status <> 'active';
create index if not exists profiles_deletion_due_idx on public.profiles (deletion_scheduled_for) where account_status = 'pending_deletion';

-- Members cannot set these columns themselves (the profile update policy allows their own row):
-- the lifecycle functions below set caspian.account_lifecycle for their own statement only.
create or replace function public.caspian_guard_account_lifecycle()
returns trigger
language plpgsql
set search_path = public, pg_temp
as $$
begin
  if auth.uid() is null or coalesce(current_setting('caspian.account_lifecycle', true), '') = 'on' then
    return new;
  end if;
  if tg_op = 'INSERT' then
    new.account_status := 'active';
    new.deactivated_at := null;
    new.deactivation_reason := null;
    new.deletion_requested_at := null;
    new.deletion_scheduled_for := null;
    new.deletion_reason := null;
    return new;
  end if;
  new.account_status := old.account_status;
  new.deactivated_at := old.deactivated_at;
  new.deactivation_reason := old.deactivation_reason;
  new.deletion_requested_at := old.deletion_requested_at;
  new.deletion_scheduled_for := old.deletion_scheduled_for;
  new.deletion_reason := old.deletion_reason;
  return new;
end;
$$;

revoke all on function public.caspian_guard_account_lifecycle() from public, anon, authenticated;

drop trigger if exists caspian_guard_account_lifecycle on public.profiles;
create trigger caspian_guard_account_lifecycle
  before insert or update on public.profiles
  for each row execute function public.caspian_guard_account_lifecycle();

-- ---------------------------------------------------------------------------------------------
-- 2. Helpers
-- ---------------------------------------------------------------------------------------------

-- True unless the account is deactivated or waiting for deletion. Reads past row security, so
-- row security policies on other tables can use it.
create or replace function public.caspian_account_active(p_user uuid)
returns boolean
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select p_user is null or not exists (
    select 1 from public.profiles p where p.id = p_user and p.account_status <> 'active'
  );
$$;

revoke all on function public.caspian_account_active(uuid) from public, anon;
grant execute on function public.caspian_account_active(uuid) to authenticated;

-- True when this session's token shows a sign-in (password, email code, Google) within the
-- window. A fresh "Verify it's you" signs in again, which adds a new entry.
create or replace function public.caspian_recent_auth(p_window interval default interval '10 minutes')
returns boolean
language sql
stable
set search_path = public, pg_temp
as $$
  select exists (
    select 1
    from jsonb_array_elements(
      case when jsonb_typeof(auth.jwt() -> 'amr') = 'array' then auth.jwt() -> 'amr' else '[]'::jsonb end
    ) as entry
    where jsonb_typeof(entry) = 'object'
      and (entry ->> 'timestamp') ~ '^[0-9]{9,11}$'
      and to_timestamp((entry ->> 'timestamp')::bigint) > now() - p_window
      and to_timestamp((entry ->> 'timestamp')::bigint) < now() + interval '5 minutes'
  );
$$;

revoke all on function public.caspian_recent_auth(interval) from public, anon;
grant execute on function public.caspian_recent_auth(interval) to authenticated;

-- ---------------------------------------------------------------------------------------------
-- 3. Hidden accounts
-- ---------------------------------------------------------------------------------------------
-- Restrictive policies narrow the existing read policies; they never widen them.

drop policy if exists "Hidden accounts: profiles" on public.profiles;
create policy "Hidden accounts: profiles"
  on public.profiles as restrictive for select to authenticated
  using (account_status = 'active' or id = auth.uid());

drop policy if exists "Hidden accounts: posts" on public.posts;
create policy "Hidden accounts: posts"
  on public.posts as restrictive for select to authenticated
  using (user_id = auth.uid() or public.caspian_account_active(user_id));

drop policy if exists "Hidden accounts: reels" on public.reels;
create policy "Hidden accounts: reels"
  on public.reels as restrictive for select to authenticated
  using (user_id = auth.uid() or public.caspian_account_active(user_id));

drop policy if exists "Hidden accounts: stories" on public.stories;
create policy "Hidden accounts: stories"
  on public.stories as restrictive for select to authenticated
  using (user_id = auth.uid() or public.caspian_account_active(user_id));

drop policy if exists "Hidden accounts: post comments" on public.post_comments;
create policy "Hidden accounts: post comments"
  on public.post_comments as restrictive for select to authenticated
  using (user_id = auth.uid() or public.caspian_account_active(user_id));

drop policy if exists "Hidden accounts: reel comments" on public.reel_comments;
create policy "Hidden accounts: reel comments"
  on public.reel_comments as restrictive for select to authenticated
  using (user_id = auth.uid() or public.caspian_account_active(user_id));

-- Members of a trip keep seeing it (their plans and expenses live there); nobody else does.
drop policy if exists "Hidden accounts: trips" on public.trips;
create policy "Hidden accounts: trips"
  on public.trips as restrictive for select to authenticated
  using (
    creator_id = auth.uid()
    or public.caspian_account_active(creator_id)
    or public.caspian_is_trip_member(id)
  );

-- Which of these people are hidden, so a list can show a placeholder in their place. Only hidden
-- accounts come back: 'deactivated', or 'deleted' for an account waiting for deletion.
create or replace function public.caspian_account_states(p_ids uuid[])
returns table (id uuid, account_status text)
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select p.id, case p.account_status when 'deactivated' then 'deactivated' else 'deleted' end
  from public.profiles p
  where auth.uid() is not null
    and p.id = any ((coalesce(p_ids, '{}'::uuid[]))[1:500])
    and p.account_status <> 'active'
    and p.id <> auth.uid();
$$;

revoke all on function public.caspian_account_states(uuid[]) from public, anon;
grant execute on function public.caspian_account_states(uuid[]) to authenticated;

-- People suggestions and @mention suggestions skip hidden accounts; messages to them stop.
-- (Each function below is its latest version with one added condition.)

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
      and c.account_status = 'active'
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
      and p.account_status = 'active'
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

create or replace function public.caspian_dm_can_send(p_recipient uuid)
returns boolean
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select auth.uid() is not null
    and p_recipient is not null
    and p_recipient <> auth.uid()
    and not public.caspian_blocked_with_me(p_recipient)
    and public.caspian_account_active(p_recipient)
    and (
      exists (
        select 1 from public.direct_messages dm
        where dm.sender_id = p_recipient and dm.recipient_id = auth.uid()
      )
      or case coalesce(
        (select p.privacy_settings ->> 'who_can_message' from public.profiles p where p.id = p_recipient),
        'everyone'
      )
        when 'no_one' then false
        when 'verified' then coalesce(
          (select p.is_verified from public.profiles p where p.id = auth.uid()),
          false
        )
        when 'companions' then public.caspian_shares_trip_with(p_recipient)
        when 'companions_followers' then exists (
          select 1 from public.follows f
          where f.status = 'accepted'
            and ((f.follower_id = auth.uid() and f.following_id = p_recipient)
              or (f.follower_id = p_recipient and f.following_id = auth.uid()))
        ) or public.caspian_shares_trip_with(p_recipient)
        else true
      end
    );
$$;

create or replace function public.get_or_create_dm_thread(target_user_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $$
declare
  me uuid := auth.uid();
  target public.profiles%rowtype;
  is_blocked boolean;
  can_send boolean;
  reason text;
  message_rule text;
  i_follow boolean;
  they_follow boolean;
  they_wrote boolean;
  has_history boolean;
begin
  if me is null then
    raise exception 'Sign in to send messages.' using errcode = '42501';
  end if;
  if target_user_id is null or target_user_id = me then
    raise exception 'Choose someone else to message.' using errcode = '22023';
  end if;
  select * into target from public.profiles p where p.id = target_user_id;
  if not found then
    raise exception 'This account no longer exists.' using errcode = 'P0002';
  end if;
  -- A deactivated account, or one waiting for deletion: the chat stays, closed, with no profile.
  if coalesce(target.account_status, 'active') <> 'active' then
    reason := case target.account_status when 'deactivated' then 'deactivated' else 'deleted' end;
    return jsonb_build_object(
      'thread_key', least(me, target_user_id)::text || '-' || greatest(me, target_user_id)::text,
      'other_user', jsonb_build_object('id', target.id, 'account_status', reason),
      'can_message', false,
      'reason', reason,
      'is_request', false,
      'has_history', exists (
        select 1 from public.direct_messages dm
        where (dm.sender_id = me and dm.recipient_id = target_user_id)
           or (dm.sender_id = target_user_id and dm.recipient_id = me)
      )
    );
  end if;

  is_blocked := public.caspian_blocked_with_me(target_user_id);
  can_send := not is_blocked and public.caspian_dm_can_send(target_user_id);
  i_follow := exists (
    select 1 from public.follows f
    where f.follower_id = me and f.following_id = target_user_id and f.status = 'accepted'
  );
  they_follow := exists (
    select 1 from public.follows f
    where f.follower_id = target_user_id and f.following_id = me and f.status = 'accepted'
  );
  they_wrote := exists (
    select 1 from public.direct_messages dm where dm.sender_id = target_user_id and dm.recipient_id = me
  );
  has_history := they_wrote or exists (
    select 1 from public.direct_messages dm where dm.sender_id = me and dm.recipient_id = target_user_id
  );

  message_rule := coalesce(target.privacy_settings ->> 'who_can_message', 'everyone');
  if is_blocked then
    reason := 'blocked';
  elsif not can_send then
    reason := 'no_one';
  end if;

  return jsonb_build_object(
    'thread_key', least(me, target_user_id)::text || '-' || greatest(me, target_user_id)::text,
    'other_user', case
      when is_blocked then jsonb_build_object('id', target.id)
      else jsonb_build_object(
        'id', target.id,
        'username', target.username,
        'full_name', target.full_name,
        'avatar_url', target.avatar_url
      )
    end,
    'can_message', can_send,
    'reason', reason,
    'is_request', not they_wrote
      and (not (i_follow or they_follow) or (message_rule = 'people_you_follow' and not they_follow)),
    'has_history', has_history
  );
end;
$$;

-- ---------------------------------------------------------------------------------------------
-- 4. Deactivate, delete, come back
-- ---------------------------------------------------------------------------------------------

create or replace function public.caspian_deactivate_account(p_reason text)
returns jsonb
language plpgsql
volatile
security definer
set search_path = public, pg_temp
as $$
declare
  v_uid uuid := auth.uid();
  v_reason text := btrim(regexp_replace(coalesce(p_reason, ''), '\s+', ' ', 'g'));
  v_status text;
begin
  if v_uid is null then
    raise exception 'Sign in to manage your account.' using errcode = '42501';
  end if;
  if not public.caspian_recent_auth() then
    raise exception 'Verify it’s you again to continue.' using errcode = '28000';
  end if;
  if char_length(v_reason) not between 1 and 500 then
    raise exception 'Choose a reason to continue.' using errcode = '22023';
  end if;
  select p.account_status into v_status from public.profiles p where p.id = v_uid for update;
  if not found then
    raise exception 'Your profile could not be found.' using errcode = 'P0002';
  end if;
  if v_status = 'pending_deletion' then
    raise exception 'Your account is already scheduled for deletion.' using errcode = '22023';
  end if;

  perform set_config('caspian.account_lifecycle', 'on', true);
  update public.profiles
  set account_status = 'deactivated', deactivated_at = now(), deactivation_reason = v_reason,
      deletion_requested_at = null, deletion_scheduled_for = null, deletion_reason = null
  where id = v_uid;
  perform set_config('caspian.account_lifecycle', '', true);

  -- No pushes while the account is away; each phone registers again after the next sign-in.
  delete from public.user_push_tokens where user_id = v_uid;

  return jsonb_build_object('account_status', 'deactivated', 'deactivated_at', now());
end;
$$;

create or replace function public.caspian_request_account_deletion(p_reason text)
returns jsonb
language plpgsql
volatile
security definer
set search_path = public, pg_temp
as $$
declare
  v_uid uuid := auth.uid();
  v_reason text := btrim(regexp_replace(coalesce(p_reason, ''), '\s+', ' ', 'g'));
  v_when timestamptz := now() + interval '45 days';
begin
  if v_uid is null then
    raise exception 'Sign in to manage your account.' using errcode = '42501';
  end if;
  if not public.caspian_recent_auth() then
    raise exception 'Verify it’s you again to continue.' using errcode = '28000';
  end if;
  if char_length(v_reason) not between 1 and 500 then
    raise exception 'Choose a reason to continue.' using errcode = '22023';
  end if;
  perform 1 from public.profiles p where p.id = v_uid for update;
  if not found then
    raise exception 'Your profile could not be found.' using errcode = 'P0002';
  end if;

  perform set_config('caspian.account_lifecycle', 'on', true);
  update public.profiles
  set account_status = 'pending_deletion', deletion_requested_at = now(), deletion_scheduled_for = v_when,
      deletion_reason = v_reason, deactivated_at = null, deactivation_reason = null
  where id = v_uid;
  perform set_config('caspian.account_lifecycle', '', true);

  delete from public.user_push_tokens where user_id = v_uid;

  return jsonb_build_object('account_status', 'pending_deletion', 'deletion_scheduled_for', v_when);
end;
$$;

-- Signing in again brings a deactivated account back. An account waiting for deletion stays
-- that way until its owner cancels.
create or replace function public.caspian_reactivate_account()
returns jsonb
language plpgsql
volatile
security definer
set search_path = public, pg_temp
as $$
declare
  v_uid uuid := auth.uid();
  v_row public.profiles%rowtype;
begin
  if v_uid is null then
    raise exception 'Sign in to manage your account.' using errcode = '42501';
  end if;
  select * into v_row from public.profiles p where p.id = v_uid for update;
  if not found then
    raise exception 'Your profile could not be found.' using errcode = 'P0002';
  end if;
  if v_row.account_status = 'deactivated' then
    perform set_config('caspian.account_lifecycle', 'on', true);
    update public.profiles set account_status = 'active', deactivated_at = null, deactivation_reason = null where id = v_uid;
    perform set_config('caspian.account_lifecycle', '', true);
    return jsonb_build_object('account_status', 'active', 'reactivated', true);
  end if;
  return jsonb_build_object('account_status', v_row.account_status, 'reactivated', false,
    'deletion_scheduled_for', v_row.deletion_scheduled_for);
end;
$$;

create or replace function public.caspian_cancel_account_deletion()
returns jsonb
language plpgsql
volatile
security definer
set search_path = public, pg_temp
as $$
declare
  v_uid uuid := auth.uid();
  v_status text;
begin
  if v_uid is null then
    raise exception 'Sign in to manage your account.' using errcode = '42501';
  end if;
  select p.account_status into v_status from public.profiles p where p.id = v_uid for update;
  if not found then
    raise exception 'Your profile could not be found.' using errcode = 'P0002';
  end if;
  if v_status = 'pending_deletion' then
    perform set_config('caspian.account_lifecycle', 'on', true);
    update public.profiles
    set account_status = 'active', deletion_requested_at = null, deletion_scheduled_for = null, deletion_reason = null
    where id = v_uid;
    perform set_config('caspian.account_lifecycle', '', true);
  end if;
  return jsonb_build_object('account_status', 'active');
end;
$$;

revoke all on function public.caspian_deactivate_account(text) from public, anon;
revoke all on function public.caspian_request_account_deletion(text) from public, anon;
revoke all on function public.caspian_reactivate_account() from public, anon;
revoke all on function public.caspian_cancel_account_deletion() from public, anon;
grant execute on function public.caspian_deactivate_account(text) to authenticated;
grant execute on function public.caspian_request_account_deletion(text) to authenticated;
grant execute on function public.caspian_reactivate_account() to authenticated;
grant execute on function public.caspian_cancel_account_deletion() to authenticated;

-- ---------------------------------------------------------------------------------------------
-- 5. Permanent deletion after 45 days
-- ---------------------------------------------------------------------------------------------
-- One row per deleted account, without any of its details: when it was due, when it went, and
-- whether its uploaded files have been cleared from storage yet (storage files cannot be removed
-- from SQL; a storage job does that and fills in media_removed_at).

create table if not exists public.account_purge_log (
  user_id uuid primary key,
  scheduled_for timestamptz,
  purged_at timestamptz,
  media_removed_at timestamptz,
  attempts integer not null default 0,
  last_error text,
  created_at timestamptz not null default now()
);

alter table public.account_purge_log enable row level security;
revoke all on public.account_purge_log from public, anon, authenticated;

create or replace function public.purge_expired_deleted_accounts()
returns integer
language plpgsql
volatile
security definer
set search_path = public, pg_temp
as $$
declare
  v_row record;
  v_done integer := 0;
begin
  for v_row in
    select p.id, p.deletion_scheduled_for
    from public.profiles p
    where p.account_status = 'pending_deletion' and p.deletion_scheduled_for <= now()
    order by p.deletion_scheduled_for
    limit 200
  loop
    begin
      insert into public.account_purge_log as l (user_id, scheduled_for, attempts)
      values (v_row.id, v_row.deletion_scheduled_for, 1)
      on conflict (user_id) do update set attempts = l.attempts + 1, scheduled_for = excluded.scheduled_for;
      -- Everything the account owns goes with it (every reference cascades or clears).
      delete from auth.users u where u.id = v_row.id;
      delete from public.profiles p where p.id = v_row.id;
      update public.account_purge_log set purged_at = now(), last_error = null where user_id = v_row.id;
      v_done := v_done + 1;
    exception when others then
      insert into public.account_purge_log as l (user_id, scheduled_for, attempts, last_error)
      values (v_row.id, v_row.deletion_scheduled_for, 1, left(sqlerrm, 500))
      on conflict (user_id) do update set attempts = l.attempts + 1, last_error = left(sqlerrm, 500);
    end;
  end loop;
  return v_done;
end;
$$;

revoke all on function public.purge_expired_deleted_accounts() from public, anon, authenticated;
grant execute on function public.purge_expired_deleted_accounts() to service_role;

-- Every day at 03:17 UTC, where pg_cron can be turned on. Without it the function still works
-- and can be run by hand or by a server job.
do $$
begin
  begin
    create extension if not exists pg_cron with schema pg_catalog;
  exception when others then
    raise notice 'pg_cron is not available here (%). Run purge_expired_deleted_accounts() on a schedule another way.', sqlerrm;
  end;
  if exists (select 1 from pg_extension where extname = 'pg_cron') then
    begin
      perform cron.unschedule(j.jobid) from cron.job j where j.jobname = 'caspian-purge-deleted-accounts';
      perform cron.schedule('caspian-purge-deleted-accounts', '17 3 * * *', 'select public.purge_expired_deleted_accounts();');
    exception when others then
      raise notice 'Could not schedule the daily purge (%).', sqlerrm;
    end;
  end if;
end;
$$;

-- ---------------------------------------------------------------------------------------------
-- 6. Post views and insights
-- ---------------------------------------------------------------------------------------------
-- Runs as the member: the post_views insert policy only accepts posts they can see. The
-- caspian_count_post_view trigger counts each member once, never the author.

create or replace function public.record_post_view(p_post_id uuid)
returns boolean
language plpgsql
volatile
set search_path = public, pg_temp
as $$
declare
  v_uid uuid := auth.uid();
  v_author uuid;
  v_added integer := 0;
begin
  if v_uid is null or p_post_id is null then
    return false;
  end if;
  -- A post this member cannot see (row security) counts nothing, and neither does the author.
  select p.user_id into v_author from public.posts p where p.id = p_post_id;
  if not found or v_author = v_uid then
    return false;
  end if;
  insert into public.post_views (post_id, user_id) values (p_post_id, v_uid) on conflict do nothing;
  get diagnostics v_added = row_count;
  return v_added > 0;
end;
$$;

revoke all on function public.record_post_view(uuid) from public, anon;
grant execute on function public.record_post_view(uuid) to authenticated;

create or replace function public.get_post_insights(p_post_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $$
declare
  v_uid uuid := auth.uid();
  v_post public.posts%rowtype;
begin
  select * into v_post from public.posts p where p.id = p_post_id;
  if v_uid is null or not found or v_post.user_id <> v_uid then
    raise exception 'Only the author can see insights for this post.' using errcode = '42501';
  end if;
  return jsonb_build_object(
    'post_id', v_post.id,
    'created_at', v_post.created_at,
    'views', coalesce(v_post.views_count, 0),
    'likes', coalesce(v_post.likes_count, 0),
    'comments', coalesce(v_post.comments_count, 0),
    'saves', (select count(*) from public.post_saves s where s.post_id = v_post.id),
    'follower_views', (
      select count(*) from public.post_views v
      join public.follows f on f.follower_id = v.user_id and f.following_id = v_uid and f.status = 'accepted'
      where v.post_id = v_post.id
    )
  );
end;
$$;

-- Who liked the post, newest first, for its author. Hidden and blocked accounts are left out.
create or replace function public.get_post_likers(p_post_id uuid, p_limit integer default 50, p_before timestamptz default null)
returns table (user_id uuid, username text, full_name text, avatar_url text, is_verified boolean, liked_at timestamptz, i_follow boolean)
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $$
declare
  v_uid uuid := auth.uid();
begin
  if v_uid is null or not exists (select 1 from public.posts p where p.id = p_post_id and p.user_id = v_uid) then
    raise exception 'Only the author can see who liked this post.' using errcode = '42501';
  end if;
  return query
    select l.user_id, btrim(pr.username), pr.full_name, pr.avatar_url, coalesce(pr.is_verified, false), l.created_at,
           exists (select 1 from public.follows f where f.follower_id = v_uid and f.following_id = l.user_id and f.status = 'accepted')
    from public.post_likes l
    join public.profiles pr on pr.id = l.user_id
    where l.post_id = p_post_id
      and pr.account_status = 'active'
      and not public.caspian_users_blocked(v_uid, l.user_id)
      and (p_before is null or l.created_at < p_before)
    order by l.created_at desc
    limit least(greatest(coalesce(p_limit, 50), 1), 100);
end;
$$;

revoke all on function public.get_post_insights(uuid) from public, anon;
revoke all on function public.get_post_likers(uuid, integer, timestamptz) from public, anon;
grant execute on function public.get_post_insights(uuid) to authenticated;
grant execute on function public.get_post_likers(uuid, integer, timestamptz) to authenticated;

-- ---------------------------------------------------------------------------------------------
-- 7. ID checks from a DigiLocker document
-- ---------------------------------------------------------------------------------------------
-- 'id_photos': photos of the card and a selfie (submit_govt_id_verification, unchanged for the
-- app). 'digilocker_document': the member's issued document as shown in their DigiLocker app, and
-- a selfie (submit_digilocker_document); one image is enough because the issued document shows
-- both sides. document_ref keeps only the issuer and document type from the DigiLocker URI (for
-- example in.gov.uidai-ADHAR), never the document number. Both go through the same checks in
-- caspian_submit_id_check and to the same review queue.

alter table public.verification_requests add column if not exists source text not null default 'id_photos';
alter table public.verification_requests add column if not exists document_ref text;

do $$
begin
  if not exists (select 1 from pg_constraint where conrelid = 'public.verification_requests'::regclass and conname = 'verification_requests_source_check') then
    alter table public.verification_requests add constraint verification_requests_source_check
      check (source in ('id_photos', 'digilocker_document', 'digilocker'));
  end if;
  if not exists (select 1 from pg_constraint where conrelid = 'public.verification_requests'::regclass and conname = 'verification_requests_document_ref_check') then
    alter table public.verification_requests add constraint verification_requests_document_ref_check
      check (document_ref is null or document_ref ~ '^[a-z0-9][a-z0-9.]{2,59}-[A-Z]{3,8}$');
  end if;
end;
$$;

create or replace function public.caspian_submit_id_check(
  p_id_type text,
  p_full_name text,
  p_dob date,
  p_id_last4 text,
  p_id_hash text,
  p_front_path text,
  p_back_path text,
  p_selfie_path text,
  p_consent boolean,
  p_source text,
  p_document_ref text
)
returns jsonb
language plpgsql
volatile
security definer
set search_path = public, extensions, pg_temp
as $$
declare
  v_uid uuid := auth.uid();
  v_type text := lower(btrim(coalesce(p_id_type, '')));
  v_name text := btrim(regexp_replace(coalesce(p_full_name, ''), '\s+', ' ', 'g'));
  v_last4 text := upper(btrim(coalesce(p_id_last4, '')));
  v_hash text := lower(btrim(coalesce(p_id_hash, '')));
  v_front text := nullif(btrim(coalesce(p_front_path, '')), '');
  v_back text := nullif(btrim(coalesce(p_back_path, '')), '');
  v_selfie text := nullif(btrim(coalesce(p_selfie_path, '')), '');
  v_source text := lower(btrim(coalesce(p_source, 'id_photos')));
  v_ref text := nullif(btrim(coalesce(p_document_ref, '')), '');
  v_pepper text;
  v_stored_hash text;
  v_row public.verification_requests%rowtype;
begin
  if v_uid is null then
    raise exception 'Sign in to verify your ID.' using errcode = '42501';
  end if;
  if exists (select 1 from public.profiles p where p.id = v_uid and p.is_verified) then
    raise exception 'Your profile is already verified.' using errcode = '22023';
  end if;
  if exists (
    select 1 from public.verification_requests v
    where v.user_id = v_uid and v.status = 'pending' and v.id_type is not null
  ) then
    raise exception 'Your verification request is already being reviewed.' using errcode = '23505';
  end if;
  if v_type not in ('aadhaar', 'pan', 'passport', 'driving_licence', 'voter_id') then
    raise exception 'Choose the type of government ID.' using errcode = '22023';
  end if;
  if v_source not in ('id_photos', 'digilocker_document') then
    raise exception 'Choose how you want to verify.' using errcode = '22023';
  end if;
  if v_source = 'digilocker_document' and v_type not in ('aadhaar', 'pan', 'driving_licence') then
    raise exception 'DigiLocker documents can be Aadhaar, PAN or a driving licence.' using errcode = '22023';
  end if;
  if v_ref is not null and (v_source <> 'digilocker_document' or v_ref !~ '^[a-z0-9][a-z0-9.]{2,59}-[A-Z]{3,8}$') then
    raise exception 'Check the DigiLocker document reference.' using errcode = '22023';
  end if;
  if char_length(v_name) not between 2 and 100 then
    raise exception 'Enter your full name exactly as it appears on the ID.' using errcode = '22023';
  end if;
  if p_dob is null or p_dob > (public.caspian_today() - interval '18 years')::date then
    raise exception 'You must be 18 or older to host or join trips.' using errcode = '22023';
  end if;
  if p_dob < (public.caspian_today() - interval '110 years')::date then
    raise exception 'Check the date of birth on your ID.' using errcode = '22023';
  end if;
  if v_last4 !~ '^[A-Z0-9]{4}$' or (v_type = 'aadhaar' and v_last4 !~ '^[0-9]{4}$') then
    raise exception 'The ID number could not be read. Please enter it again.' using errcode = '22023';
  end if;
  if v_hash !~ '^[0-9a-f]{64}$' then
    raise exception 'The ID number could not be read. Please enter it again.' using errcode = '22023';
  end if;
  if not coalesce(p_consent, false) then
    raise exception 'Please agree to the ID check to continue.' using errcode = '22023';
  end if;

  -- Each photo must be a file this member uploaded into their own folder of the private bucket.
  if v_front is null or v_front not like v_uid::text || '/%'
    or not exists (select 1 from storage.objects o where o.bucket_id = 'verification-docs' and o.name = v_front) then
    raise exception '%', case when v_source = 'digilocker_document' then 'Add the document from your DigiLocker app.'
      else 'Add a clear photo of the front of your ID.' end using errcode = '22023';
  end if;
  -- Aadhaar, driving licence and voter ID have two printed sides; PAN and passport need only one.
  if (v_back is null and v_source = 'id_photos' and v_type in ('aadhaar', 'driving_licence', 'voter_id'))
    or (v_back is not null and (
      v_back not like v_uid::text || '/%'
      or not exists (select 1 from storage.objects o where o.bucket_id = 'verification-docs' and o.name = v_back)
    )) then
    raise exception 'Add a clear photo of the back of your ID.' using errcode = '22023';
  end if;
  if v_selfie is null or v_selfie not like v_uid::text || '/%'
    or not exists (select 1 from storage.objects o where o.bucket_id = 'verification-docs' and o.name = v_selfie) then
    raise exception 'Add a live selfie so we can match you to the ID.' using errcode = '22023';
  end if;
  if v_front = v_selfie or v_front = v_back or v_back = v_selfie then
    raise exception 'Use a different photo for each side of the ID and for the selfie.' using errcode = '22023';
  end if;

  if (select count(*) from public.verification_requests v
      where v.user_id = v_uid and v.created_at > now() - interval '24 hours') >= 3 then
    raise exception 'You have sent 3 requests today. Please try again tomorrow.' using errcode = '54000';
  end if;

  select s.decrypted_secret into v_pepper from vault.decrypted_secrets s where s.name = 'caspian_id_hash_pepper';
  if v_pepper is null then
    raise exception 'ID verification is not available right now. Please try again later.' using errcode = 'P0001';
  end if;
  v_stored_hash := encode(hmac(v_hash, v_pepper, 'sha256'), 'hex');

  -- One government ID, one account: pending, approved and revoked IDs of other accounts are taken.
  if exists (
    select 1 from public.verification_requests v
    where v.id_hash = v_stored_hash and v.user_id <> v_uid and v.status in ('pending', 'approved', 'revoked')
  ) then
    raise exception 'This ID is already linked to another Caspian Pal account. If it is yours, contact support.'
      using errcode = '23505';
  end if;

  -- A note-only request from before ID checks gives way to this one.
  update public.verification_requests
  set status = 'rejected', reviewed_at = now(), rejection_reason = 'Replaced by a government ID check.'
  where user_id = v_uid and status = 'pending' and id_type is null;

  begin
    insert into public.verification_requests (
      user_id, note, id_type, full_name_on_id, dob_on_id, id_last4, id_hash,
      front_path, back_path, selfie_path, consent_accepted_at, source, document_ref
    )
    values (v_uid, '', v_type, v_name, p_dob, v_last4, v_stored_hash, v_front, v_back, v_selfie, now(), v_source, v_ref)
    returning * into v_row;
  exception when unique_violation then
    raise exception 'This ID is already linked to another Caspian Pal account. If it is yours, contact support.'
      using errcode = '23505';
  end;

  insert into public.verification_audit_log (request_id, user_id, actor_id, action)
  values (v_row.id, v_uid, v_uid, 'submitted');

  return jsonb_build_object(
    'id', v_row.id, 'status', v_row.status, 'created_at', v_row.created_at,
    'id_type', v_row.id_type, 'id_last4', v_row.id_last4, 'source', v_row.source
  );
end;
$$;

revoke all on function public.caspian_submit_id_check(text, text, date, text, text, text, text, text, boolean, text, text) from public, anon, authenticated;

create or replace function public.submit_govt_id_verification(
  p_id_type text,
  p_full_name text,
  p_dob date,
  p_id_last4 text,
  p_id_hash text,
  p_front_path text,
  p_back_path text,
  p_selfie_path text,
  p_consent boolean
)
returns jsonb
language sql
volatile
security definer
set search_path = public, pg_temp
as $$
  select public.caspian_submit_id_check(p_id_type, p_full_name, p_dob, p_id_last4, p_id_hash,
    p_front_path, p_back_path, p_selfie_path, p_consent, 'id_photos', null);
$$;

create or replace function public.submit_digilocker_document(
  p_id_type text,
  p_full_name text,
  p_dob date,
  p_id_last4 text,
  p_id_hash text,
  p_document_path text,
  p_selfie_path text,
  p_consent boolean,
  p_document_ref text default null
)
returns jsonb
language sql
volatile
security definer
set search_path = public, pg_temp
as $$
  select public.caspian_submit_id_check(p_id_type, p_full_name, p_dob, p_id_last4, p_id_hash,
    p_document_path, null, p_selfie_path, p_consent, 'digilocker_document', p_document_ref);
$$;

revoke all on function public.submit_govt_id_verification(text, text, date, text, text, text, text, text, boolean) from public, anon;
revoke all on function public.submit_digilocker_document(text, text, date, text, text, text, text, boolean, text) from public, anon;
grant execute on function public.submit_govt_id_verification(text, text, date, text, text, text, text, text, boolean) to authenticated;
grant execute on function public.submit_digilocker_document(text, text, date, text, text, text, text, boolean, text) to authenticated;

create or replace function public.admin_list_verifications(p_status text default 'pending', p_limit integer default 50)
returns jsonb
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $$
declare
  v_status text := lower(coalesce(nullif(btrim(p_status), ''), 'pending'));
  v_limit integer := least(greatest(coalesce(p_limit, 50), 1), 200);
  v_rows jsonb;
begin
  if not public.caspian_is_admin() then
    raise exception 'Only Caspian Pal admins can review ID verifications.' using errcode = '42501';
  end if;
  if v_status not in ('pending', 'approved', 'rejected', 'revoked', 'all') then
    raise exception 'Unknown status.' using errcode = '22023';
  end if;

  select coalesce(jsonb_agg(row_data order by pending_rank, sort_key), '[]'::jsonb) into v_rows
  from (
    select
      case when v.status = 'pending' then 0 else 1 end as pending_rank,
      case when v.status = 'pending' then extract(epoch from v.created_at) else -extract(epoch from coalesce(v.reviewed_at, v.created_at)) end as sort_key,
      jsonb_build_object(
        'id', v.id,
        'user_id', v.user_id,
        'status', v.status,
        'note', v.note,
        'id_type', v.id_type,
        'full_name_on_id', v.full_name_on_id,
        'dob_on_id', v.dob_on_id,
        'id_last4', v.id_last4,
        'front_path', v.front_path,
        'back_path', v.back_path,
        'selfie_path', v.selfie_path,
        'source', v.source,
        'document_ref', v.document_ref,
        'consent_accepted_at', v.consent_accepted_at,
        'rejection_reason', v.rejection_reason,
        'created_at', v.created_at,
        'reviewed_at', v.reviewed_at,
        'reviewer_username', (select r.username from public.profiles r where r.id = v.reviewed_by),
        'username', p.username,
        'full_name', p.full_name,
        'avatar_url', p.avatar_url,
        'joined_at', p.created_at,
        'is_verified', p.is_verified,
        'attempts', (select count(*) from public.verification_requests a where a.user_id = v.user_id),
        'same_id_elsewhere', (
          select count(*) from public.verification_requests d
          where v.id_hash is not null and d.id_hash = v.id_hash and d.user_id <> v.user_id
        ),
        'history', coalesce((
          select jsonb_agg(jsonb_build_object('action', h.action, 'reason', h.reason, 'at', h.created_at) order by h.created_at desc)
          from (select * from public.verification_audit_log l where l.user_id = v.user_id order by l.created_at desc limit 6) h
        ), '[]'::jsonb)
      ) as row_data
    from public.verification_requests v
    join public.profiles p on p.id = v.user_id
    where v_status = 'all' or v.status = v_status
    order by case when v.status = 'pending' then v.created_at end asc nulls last,
             coalesce(v.reviewed_at, v.created_at) desc
    limit v_limit
  ) listed;
  return v_rows;
end;
$$;
