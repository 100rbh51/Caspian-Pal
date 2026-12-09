create extension if not exists pgcrypto;

create table if not exists public.reels (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  username text not null,
  avatar_url text,
  media_type text not null default 'video' check (media_type in ('video', 'slideshow')),
  media_paths text[] not null default '{}',
  video_path text,
  caption text not null default '' check (char_length(caption) <= 2200),
  topic text not null default 'Lifestyle',
  location text,
  audio_track text,
  audio_path text,
  cover_path text,
  collaborator_id uuid references auth.users(id) on delete set null,
  trial_reel boolean not null default false,
  source_reel_id uuid references public.reels(id) on delete set null,
  text_overlay jsonb,
  sticker jsonb,
  capture_speed numeric not null default 1 check (capture_speed in (0.5, 1, 2)),
  likes_count integer not null default 0 check (likes_count >= 0),
  comments_count integer not null default 0 check (comments_count >= 0),
  views_count bigint not null default 0 check (views_count >= 0),
  created_at timestamptz not null default now()
);

alter table public.reels
  add column if not exists username text,
  add column if not exists avatar_url text,
  add column if not exists media_type text not null default 'video',
  add column if not exists media_paths text[] not null default '{}',
  add column if not exists video_path text,
  add column if not exists caption text not null default '',
  add column if not exists topic text not null default 'Lifestyle',
  add column if not exists location text,
  add column if not exists audio_track text,
  add column if not exists audio_path text,
  add column if not exists cover_path text,
  add column if not exists collaborator_id uuid references auth.users(id) on delete set null,
  add column if not exists trial_reel boolean not null default false,
  add column if not exists source_reel_id uuid references public.reels(id) on delete set null,
  add column if not exists text_overlay jsonb,
  add column if not exists sticker jsonb,
  add column if not exists capture_speed numeric not null default 1,
  add column if not exists likes_count integer not null default 0,
  add column if not exists comments_count integer not null default 0,
  add column if not exists views_count bigint not null default 0;

update public.reels
set media_paths = array[video_path]
where cardinality(media_paths) = 0 and video_path is not null;

update public.reels r
set username = coalesce(nullif(p.username, ''), 'member_' || left(replace(r.user_id::text, '-', ''), 12)),
    avatar_url = coalesce(r.avatar_url, p.avatar_url)
from public.profiles p
where p.id = r.user_id and (r.username is null or r.username = '');

update public.reels r
set username = 'member_' || left(replace(r.user_id::text, '-', ''), 12)
where r.username is null or r.username = '';

alter table public.reels alter column username set not null;

create index if not exists reels_created_at_idx on public.reels (created_at desc);
create index if not exists reels_topic_created_at_idx on public.reels (topic, created_at desc);
create index if not exists reels_user_created_at_idx on public.reels (user_id, created_at desc);

create table if not exists public.reel_likes (
  reel_id uuid not null references public.reels(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (reel_id, user_id)
);

create table if not exists public.reel_comments (
  id uuid primary key default gen_random_uuid(),
  reel_id uuid not null references public.reels(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  username text not null,
  avatar_url text,
  body text not null check (char_length(trim(body)) between 1 and 2000),
  created_at timestamptz not null default now()
);

create index if not exists reel_comments_created_idx on public.reel_comments (reel_id, created_at asc);

create table if not exists public.reel_saves (
  reel_id uuid not null references public.reels(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (reel_id, user_id)
);

create table if not exists public.reel_votes (
  reel_id uuid not null references public.reels(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  option_index smallint check (option_index is null or option_index between 0 and 1),
  slider_value smallint check (slider_value is null or slider_value between 0 and 100),
  created_at timestamptz not null default now(),
  primary key (reel_id, user_id),
  check ((option_index is null) <> (slider_value is null))
);

create table if not exists public.reel_views (
  reel_id uuid not null references public.reels(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  viewed_at timestamptz not null default now(),
  primary key (reel_id, user_id)
);

alter table public.reels enable row level security;
alter table public.reel_likes enable row level security;
alter table public.reel_comments enable row level security;
alter table public.reel_saves enable row level security;
alter table public.reel_votes enable row level security;
alter table public.reel_views enable row level security;

drop policy if exists "Authenticated users can read reels" on public.reels;
create policy "Authenticated users can read reels"
  on public.reels for select to authenticated
  using (
    auth.uid() is not null
    and (
      trial_reel = false
      or user_id = auth.uid()
      or not exists (
        select 1
        from public.user_follows f
        where f.follower_id = auth.uid()
          and f.following_id = reels.user_id
      )
    )
  );

drop policy if exists "Users can create their own reels" on public.reels;
create policy "Users can create their own reels"
  on public.reels for insert to authenticated
  with check (
    user_id = auth.uid()
    and exists (
      select 1 from public.profiles p
      where p.id = auth.uid() and p.username = reels.username
    )
    and cardinality(media_paths) between 1 and 10
    and (video_path is null or video_path = any(media_paths))
    and not exists (
      select 1 from unnest(media_paths) as paths(path)
      where path !~ ('^' || auth.uid()::text || '/media/[^/]+$')
    )
    and (cover_path is null or cover_path ~ ('^' || auth.uid()::text || '/covers/[^/]+$'))
    and (audio_path is null or audio_path ~ ('^' || auth.uid()::text || '/audio/[^/]+$'))
    and likes_count = 0
    and comments_count = 0
    and views_count = 0
  );

drop policy if exists "Users can delete their own reels" on public.reels;
create policy "Users can delete their own reels"
  on public.reels for delete to authenticated
  using (user_id = auth.uid());

grant select, insert, delete on public.reels to authenticated;

drop policy if exists "Authenticated users can read reel likes" on public.reel_likes;
create policy "Authenticated users can read reel likes"
  on public.reel_likes for select to authenticated
  using (auth.uid() is not null);

drop policy if exists "Users can like reels as themselves" on public.reel_likes;
create policy "Users can like reels as themselves"
  on public.reel_likes for insert to authenticated
  with check (user_id = auth.uid());

drop policy if exists "Users can unlike their reel likes" on public.reel_likes;
create policy "Users can unlike their reel likes"
  on public.reel_likes for delete to authenticated
  using (user_id = auth.uid());

grant select, insert, delete on public.reel_likes to authenticated;

drop policy if exists "Authenticated users can read reel comments" on public.reel_comments;
create policy "Authenticated users can read reel comments"
  on public.reel_comments for select to authenticated
  using (auth.uid() is not null);

drop policy if exists "Users can comment on reels as themselves" on public.reel_comments;
create policy "Users can comment on reels as themselves"
  on public.reel_comments for insert to authenticated
  with check (
    user_id = auth.uid()
    and char_length(trim(body)) between 1 and 2000
    and exists (
      select 1 from public.profiles p
      where p.id = auth.uid() and p.username = reel_comments.username
    )
  );

drop policy if exists "Users can delete their own reel comments" on public.reel_comments;
create policy "Users can delete their own reel comments"
  on public.reel_comments for delete to authenticated
  using (user_id = auth.uid());

grant select, insert, delete on public.reel_comments to authenticated;

drop policy if exists "Users can read their own saved reels" on public.reel_saves;
create policy "Users can read their own saved reels"
  on public.reel_saves for select to authenticated
  using (user_id = auth.uid());

drop policy if exists "Users can save reels as themselves" on public.reel_saves;
create policy "Users can save reels as themselves"
  on public.reel_saves for insert to authenticated
  with check (user_id = auth.uid());

drop policy if exists "Users can unsave their reels" on public.reel_saves;
create policy "Users can unsave their reels"
  on public.reel_saves for delete to authenticated
  using (user_id = auth.uid());

grant select, insert, delete on public.reel_saves to authenticated;

drop policy if exists "Authenticated users can read reel votes" on public.reel_votes;
drop policy if exists "Users can read their own reel votes" on public.reel_votes;
create policy "Users can read their own reel votes"
  on public.reel_votes for select to authenticated
  using (user_id = auth.uid());

drop policy if exists "Users can vote as themselves" on public.reel_votes;
create policy "Users can vote as themselves"
  on public.reel_votes for insert to authenticated
  with check (user_id = auth.uid());

drop policy if exists "Users can change their reel vote" on public.reel_votes;
create policy "Users can change their reel vote"
  on public.reel_votes for update to authenticated
  using (user_id = auth.uid())
  with check (user_id = auth.uid());

grant select, insert, update on public.reel_votes to authenticated;

create or replace function public.get_reel_vote_results(p_reel_ids uuid[])
returns table (
  reel_id uuid,
  option_counts bigint[],
  vote_total bigint,
  slider_average numeric,
  current_option_index smallint,
  current_slider_value smallint
)
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select
    v.reel_id,
    array[
      count(*) filter (where v.option_index = 0),
      count(*) filter (where v.option_index = 1)
    ]::bigint[],
    count(*)::bigint,
    avg(v.slider_value)::numeric,
    max(v.option_index) filter (where v.user_id = auth.uid()),
    max(v.slider_value) filter (where v.user_id = auth.uid())
  from public.reel_votes v
  where auth.uid() is not null
    and v.reel_id = any(p_reel_ids)
  group by v.reel_id
$$;

revoke all on function public.get_reel_vote_results(uuid[]) from public;
grant execute on function public.get_reel_vote_results(uuid[]) to authenticated;

drop policy if exists "Users can read their own reel views" on public.reel_views;
create policy "Users can read their own reel views"
  on public.reel_views for select to authenticated
  using (user_id = auth.uid());

drop policy if exists "Users can record their own reel views" on public.reel_views;
create policy "Users can record their own reel views"
  on public.reel_views for insert to authenticated
  with check (user_id = auth.uid());

grant select, insert on public.reel_views to authenticated;

create or replace function public.caspian_update_reel_count()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  target_reel_id uuid;
  count_column text;
begin
  if tg_op = 'DELETE' then
    target_reel_id := old.reel_id;
  else
    target_reel_id := new.reel_id;
  end if;
  if tg_table_name = 'reel_likes' then
    count_column := 'likes_count';
  elsif tg_table_name = 'reel_comments' then
    count_column := 'comments_count';
  else
    count_column := 'views_count';
  end if;

  if tg_op = 'INSERT' then
    execute format('update public.reels set %I = %I + 1 where id = $1', count_column, count_column)
      using target_reel_id;
    return new;
  end if;

  execute format('update public.reels set %I = greatest(%I - 1, 0) where id = $1', count_column, count_column)
    using target_reel_id;
  return old;
end;
$$;

drop trigger if exists caspian_reel_like_count on public.reel_likes;
create trigger caspian_reel_like_count
  after insert or delete on public.reel_likes
  for each row execute function public.caspian_update_reel_count();

drop trigger if exists caspian_reel_comment_count on public.reel_comments;
create trigger caspian_reel_comment_count
  after insert or delete on public.reel_comments
  for each row execute function public.caspian_update_reel_count();

drop trigger if exists caspian_reel_view_count on public.reel_views;
create trigger caspian_reel_view_count
  after insert on public.reel_views
  for each row execute function public.caspian_update_reel_count();

update public.reels r
set likes_count = (select count(*) from public.reel_likes l where l.reel_id = r.id),
    comments_count = (select count(*) from public.reel_comments c where c.reel_id = r.id),
    views_count = greatest(
      r.views_count,
      (select count(*) from public.reel_views v where v.reel_id = r.id)
    );

alter table public.reels
  alter column likes_count set default 0,
  alter column likes_count set not null,
  alter column comments_count set default 0,
  alter column comments_count set not null,
  alter column views_count set default 0,
  alter column views_count set not null;

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'reels',
  'reels',
  true,
  157286400,
  array['video/mp4', 'video/webm', 'video/quicktime', 'image/jpeg', 'image/png', 'image/webp', 'image/gif', 'audio/mpeg', 'audio/mp4', 'audio/webm', 'audio/wav', 'audio/x-wav']
)
on conflict (id) do update
  set public = excluded.public,
      file_size_limit = excluded.file_size_limit,
      allowed_mime_types = excluded.allowed_mime_types;

drop policy if exists "Public can read reel media" on storage.objects;
create policy "Public can read reel media"
  on storage.objects for select to public
  using (bucket_id = 'reels');

drop policy if exists "Users can upload their own reel media" on storage.objects;
create policy "Users can upload their own reel media"
  on storage.objects for insert to authenticated
  with check (
    bucket_id = 'reels'
    and (storage.foldername(name))[1] = auth.uid()::text
    and (storage.foldername(name))[2] in ('media', 'covers', 'audio', 'backgrounds')
  );

drop policy if exists "Users can delete their own reel media" on storage.objects;
create policy "Users can delete their own reel media"
  on storage.objects for delete to authenticated
  using (
    bucket_id = 'reels'
    and (storage.foldername(name))[1] = auth.uid()::text
  );

do $$
declare
  target_table text;
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    foreach target_table in array array['reels', 'reel_likes', 'reel_comments', 'reel_votes']
    loop
      if not exists (
        select 1 from pg_publication_tables
        where pubname = 'supabase_realtime'
          and schemaname = 'public'
          and tablename = target_table
      ) then
        execute format('alter publication supabase_realtime add table public.%I', target_table);
      end if;
    end loop;
  end if;
end
$$;
