-- Caspian Pal: a host's own cover photo for a trip.
--
-- Adds (additive, safe to re-run):
--   * trips.cover_url - a photo the host uploaded for the trip card: a public link into the
--     social-media bucket, under <host id>/trip-covers/. Null means the app shows a photo of the
--     place instead. The check ties the link to the trip's own host, so a trip can only use a
--     photo its host uploaded.
--   * Hosts set it like the other trip details (column-level grants, as for cost_split).
--   * The social-media upload policy gains the trip-covers folder (still only your own folder).
--
-- The app works before this is applied: trip reads retry without the column, and Post a trip
-- offers the place photo only.
--
-- Requires 20261220000000_trips_and_tracker.sql and 20261210030000_dm_groups_and_calls.sql.

alter table public.trips
  add column if not exists cover_url text;

do $$
begin
  if not exists (
    select 1 from pg_constraint
    where conrelid = 'public.trips'::regclass and conname = 'trips_cover_url_own_upload'
  ) then
    alter table public.trips
      add constraint trips_cover_url_own_upload check (
        cover_url is null or (
          char_length(cover_url) <= 600
          and cover_url ~ ('^https://[a-z0-9.-]+/storage/v1/object/public/social-media/'
            || creator_id::text || '/trip-covers/[A-Za-z0-9._-]{1,120}$')
        )
      );
  end if;
end;
$$;

grant insert (cover_url) on public.trips to authenticated;
grant update (cover_url) on public.trips to authenticated;

-- Uploads: your own folder only, now with trip-covers beside the others.
drop policy if exists "Users can upload their own social media" on storage.objects;
create policy "Users can upload their own social media"
  on storage.objects for insert to authenticated
  with check (
    bucket_id = 'social-media'
    and (storage.foldername(name))[1] = auth.uid()::text
    and (storage.foldername(name))[2] in ('posts', 'stories', 'avatars', 'highlights', 'messages', 'trip-covers')
  );

notify pgrst, 'reload schema';
