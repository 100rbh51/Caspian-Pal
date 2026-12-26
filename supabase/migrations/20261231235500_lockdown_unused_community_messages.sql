-- Closes the old Lounge chat table (community_messages, 20261121000000) to the app.
--
-- The app stopped using it when travel communities arrived (their chat is
-- travel_community_messages, members only). It is empty, but its policies still let any signed-in
-- member read every row and post into it, and it still streams over Realtime.
--
-- This keeps the table (and anything in it) but:
--   * drops both policies, so with row level security on, members and visitors get no rows;
--   * revokes every privilege from anon and authenticated;
--   * takes it out of the supabase_realtime publication.
-- The service role and the SQL editor can still read it. Nothing in the app reads or writes it.
-- Safe to run more than once.

alter table public.community_messages enable row level security;

drop policy if exists "Authenticated users can read community chat" on public.community_messages;
drop policy if exists "Users can send as themselves in community chat" on public.community_messages;

revoke all on public.community_messages from anon, authenticated;

do $lockdown$
begin
  if exists (
    select 1 from pg_publication_tables
     where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'community_messages'
  ) then
    alter publication supabase_realtime drop table public.community_messages;
  end if;
end;
$lockdown$;

comment on table public.community_messages is
  'Unused (the old Lounge chat). Closed to the app by 20261231235500: no policies, no anon or authenticated privileges, not in Realtime.';
