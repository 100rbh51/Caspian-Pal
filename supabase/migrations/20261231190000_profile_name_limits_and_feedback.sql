-- Profile name limits and in-app feedback.
--
--   1. Username: one change every 15 days (profiles.username_changed_at).
--   2. Full name: 2 changes in any rolling 90 days (profiles.name_change_history).
--      A trigger on profiles enforces both, so every path (Edit profile, Settings, the RPC below,
--      a direct update) follows the same rule. Leaving your own member_<id> placeholder username
--      is free, and so is giving a name to a profile that has none (so the sign-in step that fills
--      an empty name never fails). Server jobs and the SQL editor (no signed-in member) are not
--      limited. Members can't set or reset the tracking columns themselves.
--   3. update_profile_identity(p_username, p_full_name): how the app changes either one.
--   4. app_feedback: bug reports and suggestions from Support and feedback. Members send and see
--      their own; admins see all of them and set their status.
--
-- Safe to run more than once.

-- ---------------------------------------------------------------------------
-- 1 and 2. Tracking columns and the guard trigger
-- ---------------------------------------------------------------------------

alter table public.profiles add column if not exists username_changed_at timestamptz;
alter table public.profiles add column if not exists name_change_history timestamptz[] not null default '{}';

create or replace function public.caspian_guard_profile_identity()
returns trigger
language plpgsql
set search_path = public, pg_temp
as $$
declare
  old_name text;
  new_name text;
  recent timestamptz[];
  days_left integer;
begin
  -- Server jobs and the SQL editor can correct names and set the tracking columns directly.
  if auth.uid() is null then
    return new;
  end if;

  if tg_op = 'INSERT' then
    new.username_changed_at := null;
    new.name_change_history := '{}';
    return new;
  end if;

  -- The tracking columns belong to this trigger.
  new.username_changed_at := old.username_changed_at;
  new.name_change_history := coalesce(old.name_change_history, '{}');

  if new.username is distinct from old.username then
    if old.username_changed_at is not null and old.username_changed_at > now() - interval '15 days' then
      days_left := greatest(1, ceil(extract(epoch from (old.username_changed_at + interval '15 days' - now())) / 86400)::integer);
      raise exception 'You can change your username again in % %.', days_left, case when days_left = 1 then 'day' else 'days' end
        using errcode = 'P0001';
    end if;
    -- Leaving your own member_<id> placeholder is the first real choice, so it doesn't start the wait.
    if not (old.username_changed_at is null
            and old.username = 'member_' || left(replace(old.id::text, '-', ''), 12)) then
      new.username_changed_at := now();
    end if;
  end if;

  old_name := nullif(btrim(coalesce(old.full_name, '')), '');
  new_name := nullif(btrim(coalesce(new.full_name, '')), '');
  if new_name is distinct from old_name then
    -- Giving a name to a profile that has none is free: the first name, and the app filling an
    -- empty name back in at sign-in. Changing or clearing a name uses one of the 2.
    if old_name is not null then
      select coalesce(array_agg(changed_at order by changed_at), '{}')
        into recent
        from unnest(coalesce(old.name_change_history, '{}')) as changed_at
       where changed_at > now() - interval '90 days';
      if coalesce(array_length(recent, 1), 0) >= 2 then
        raise exception 'You’ve changed your name 2 times in 90 days. You can change it again on %.',
          to_char((recent[1] + interval '90 days') at time zone 'Asia/Kolkata', 'FMDD FMMonth YYYY')
          using errcode = 'P0001';
      end if;
      new.name_change_history := recent || now();
    end if;
  end if;

  return new;
end;
$$;

drop trigger if exists caspian_guard_profile_identity on public.profiles;
create trigger caspian_guard_profile_identity
  before insert or update on public.profiles
  for each row execute function public.caspian_guard_profile_identity();

-- ---------------------------------------------------------------------------
-- 3. update_profile_identity: change your username, your name, or both
-- ---------------------------------------------------------------------------
-- A null argument keeps that field. An empty name clears it. Runs as the member, so row level
-- security and the guard trigger above both apply.

create or replace function public.update_profile_identity(p_username text default null, p_full_name text default null)
returns public.profiles
language plpgsql
security invoker
set search_path = public, pg_temp
as $$
declare
  me uuid := auth.uid();
  next_username text;
  saved public.profiles;
begin
  if me is null then
    raise exception 'Sign in to change your profile.' using errcode = 'P0001';
  end if;

  if p_username is not null then
    next_username := lower(btrim(regexp_replace(p_username, '^@', '')));
    if next_username !~ '^[a-z0-9_]{3,20}$' then
      raise exception 'Use 3 to 20 characters: lowercase letters, numbers and underscores.' using errcode = 'P0001';
    end if;
  end if;

  update public.profiles
     set username = coalesce(next_username, username),
         full_name = case when p_full_name is null then full_name else nullif(left(btrim(p_full_name), 100), '') end
   where id = me
  returning * into saved;

  if not found then
    raise exception 'Your profile could not be found.' using errcode = 'P0001';
  end if;
  return saved;
end;
$$;

revoke all on function public.update_profile_identity(text, text) from public, anon;
grant execute on function public.update_profile_identity(text, text) to authenticated;

-- ---------------------------------------------------------------------------
-- 4. app_feedback
-- ---------------------------------------------------------------------------

create table if not exists public.app_feedback (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references public.profiles(id) on delete cascade,
  category text not null,
  message text not null,
  screen text,
  app_version text,
  platform text,
  status text not null default 'new',
  created_at timestamptz not null default now(),
  constraint app_feedback_category_valid check (category in ('bug', 'suggestion')),
  constraint app_feedback_message_length check (char_length(message) between 5 and 2000),
  constraint app_feedback_screen_length check (screen is null or char_length(screen) <= 60),
  constraint app_feedback_version_length check (app_version is null or char_length(app_version) <= 20),
  constraint app_feedback_platform_valid check (platform is null or platform in ('android', 'ios', 'web')),
  constraint app_feedback_status_valid check (status in ('new', 'reviewing', 'planned', 'done'))
);

create index if not exists app_feedback_user_created_idx on public.app_feedback (user_id, created_at desc);
create index if not exists app_feedback_status_created_idx on public.app_feedback (status, created_at desc);

-- New feedback always starts as 'new' with the server's time, and a member can send 10 a day.
create or replace function public.caspian_prepare_app_feedback()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  recent_count integer;
begin
  new.message := btrim(coalesce(new.message, ''));
  new.screen := nullif(btrim(coalesce(new.screen, '')), '');
  new.status := 'new';
  new.created_at := now();
  select count(*) into recent_count
    from public.app_feedback
   where user_id = new.user_id and created_at > now() - interval '24 hours';
  if recent_count >= 10 then
    raise exception 'You’ve sent 10 reports today. Thank you. Our team reads every one.' using errcode = 'P0001';
  end if;
  return new;
end;
$$;

drop trigger if exists caspian_prepare_app_feedback on public.app_feedback;
create trigger caspian_prepare_app_feedback
  before insert on public.app_feedback
  for each row execute function public.caspian_prepare_app_feedback();

alter table public.app_feedback enable row level security;

drop policy if exists "Members and admins read feedback" on public.app_feedback;
create policy "Members and admins read feedback"
  on public.app_feedback for select to authenticated
  using (user_id = auth.uid() or public.caspian_is_admin());

drop policy if exists "Members send feedback" on public.app_feedback;
create policy "Members send feedback"
  on public.app_feedback for insert to authenticated
  with check (user_id = auth.uid());

drop policy if exists "Admins update feedback status" on public.app_feedback;
create policy "Admins update feedback status"
  on public.app_feedback for update to authenticated
  using (public.caspian_is_admin())
  with check (public.caspian_is_admin());

revoke all on public.app_feedback from anon, authenticated;
grant select on public.app_feedback to authenticated;
grant insert (category, message, screen, app_version, platform) on public.app_feedback to authenticated;
grant update (status) on public.app_feedback to authenticated;
