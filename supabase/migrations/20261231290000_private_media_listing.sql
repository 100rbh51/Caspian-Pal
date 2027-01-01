-- Applied to the live project on 2027-01-01.
-- File listing: people can list (and delete) only their own folders. Public file addresses keep
-- working, because public buckets serve them without a policy.
drop policy if exists "Public can read social media" on storage.objects;
drop policy if exists "Public can read reel media" on storage.objects;

create policy "Members list their own social media" on storage.objects for select to authenticated
  using (bucket_id = 'social-media' and (storage.foldername(name))[1] = auth.uid()::text);
create policy "Members list their own reel media" on storage.objects for select to authenticated
  using (bucket_id = 'reels' and (storage.foldername(name))[1] = auth.uid()::text);

-- The old conversation tables are unused and empty; close their open rules.
drop policy if exists "members readable" on public.conversation_members;
drop policy if exists "join as self" on public.conversation_members;
create policy "Members see their own memberships" on public.conversation_members for select to authenticated
  using (user_id = auth.uid());
