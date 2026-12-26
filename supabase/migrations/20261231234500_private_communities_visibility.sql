-- Communities are members only unless an admin explicitly makes one public.
--
-- Who can see a community:
--   * its members (travel_community_members), and its creator;
--   * nobody else, unless an admin made it public with caspian_set_community_discoverable. A public
--     community appears in caspian_suggested_communities as a card (name, region or interest,
--     description, photo, member count) and can be joined with one tap. Its row, members and chat
--     still open to members only.
-- There are no pending invites: a member adds someone (caspian_add_community_members), and that
-- makes them a member straight away.
--
-- This migration:
--   1. makes every new community members only, whatever the insert asks for (a trigger). Going
--      public is always a second, explicit step by an admin.
--   2. switches communities that are currently listed back to members only, once. Before this,
--      "Show in suggestions" listed them for every traveller; their admins can make them public
--      again from Community info, now labelled "Public community".
--   3. restates the members-only read policy on travel_communities (unchanged rule).
--
-- is_discoverable keeps its name (installed apps read it); it means "public".
-- Safe to run more than once: step 2 runs only the first time (it marks the column when done).

alter table public.travel_communities alter column is_discoverable set default false;

-- 1. New communities start members only.
create or replace function public.caspian_new_community_members_only()
returns trigger
language plpgsql
set search_path = public, pg_temp
as $$
begin
  new.is_discoverable := false;
  return new;
end;
$$;

drop trigger if exists travel_communities_members_only on public.travel_communities;
create trigger travel_communities_members_only
  before insert on public.travel_communities
  for each row execute function public.caspian_new_community_members_only();

revoke all on function public.caspian_new_community_members_only() from public, anon, authenticated;

-- 2. Listed communities go back to members only, the first time this runs.
do $reset$
declare
  marker constant text := 'Public community: only an admin turns this on (caspian_set_community_discoverable). New communities start members only (20261231234500).';
  current_note text;
begin
  select col_description('public.travel_communities'::regclass, a.attnum) into current_note
    from pg_attribute a
   where a.attrelid = 'public.travel_communities'::regclass and a.attname = 'is_discoverable';
  if current_note is distinct from marker then
    update public.travel_communities set is_discoverable = false where is_discoverable;
    execute format('comment on column public.travel_communities.is_discoverable is %L', marker);
  end if;
end;
$reset$;

-- 3. Only the creator and members read a community's row.
alter table public.travel_communities enable row level security;
drop policy if exists "Members can see their communities" on public.travel_communities;
create policy "Members can see their communities"
  on public.travel_communities for select
  to authenticated
  using (
    created_by = auth.uid()
    or exists (
      select 1 from public.travel_community_members m
       where m.community_id = travel_communities.id and m.user_id = auth.uid()
    )
  );
