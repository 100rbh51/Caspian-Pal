-- The card a profile link shows to someone who isn't signed in (caspianpal.me/@username).
--
-- profiles is readable by signed-in members only, so a visitor opening a shared profile link or QR
-- code could see nothing. caspian_public_profile_card(p_username) returns just what the Privacy
-- Policy says can always be seen: the username, name and profile photo.
--   * Exact usernames only (3 to 20 of a-z, 0-9 and _). No partial matches, so it can't be used
--     to list or search accounts.
--   * Active accounts only, like the "Hidden accounts" policy on profiles: deactivated accounts and
--     accounts waiting to be deleted return nothing.
--   * Never a bio, counts, posts, trips or anything else, whether the account is public or private.
--   * A name that looks like an email address is left out.
-- Safe to run more than once.

create or replace function public.caspian_public_profile_card(p_username text)
returns table (username text, full_name text, avatar_url text)
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select p.username,
         case when coalesce(btrim(p.full_name), '') = '' or p.full_name like '%@%' then null else btrim(p.full_name) end,
         case when coalesce(p.avatar_url, '') like 'https://%' then p.avatar_url else null end
    from public.profiles p
   where lower(btrim(coalesce(p_username, ''))) ~ '^[a-z0-9_]{3,20}$'
     and p.username = lower(btrim(p_username))
     and p.account_status = 'active'
   limit 1;
$$;

revoke all on function public.caspian_public_profile_card(text) from public;
grant execute on function public.caspian_public_profile_card(text) to anon, authenticated;
