create extension if not exists pgcrypto;

create table if not exists public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  username text,
  full_name text,
  avatar_url text,
  bio text,
  created_at timestamptz not null default now()
);

alter table public.profiles
  add column if not exists username text,
  add column if not exists full_name text,
  add column if not exists avatar_url text,
  add column if not exists bio text,
  add column if not exists created_at timestamptz not null default now();

create index if not exists profiles_username_search_idx
  on public.profiles (lower(username))
  where username is not null;

alter table public.profiles enable row level security;

drop policy if exists "Authenticated users can read profiles" on public.profiles;
create policy "Authenticated users can read profiles"
  on public.profiles for select to authenticated
  using (auth.uid() is not null);

drop policy if exists "Users can insert their own profile" on public.profiles;
create policy "Users can insert their own profile"
  on public.profiles for insert to authenticated
  with check (id = auth.uid());

drop policy if exists "Users can update their own profile" on public.profiles;
create policy "Users can update their own profile"
  on public.profiles for update to authenticated
  using (id = auth.uid())
  with check (id = auth.uid());

grant select, insert, update on public.profiles to authenticated;

create or replace function public.caspian_sync_auth_profile()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  profile_username text;
begin
  profile_username := nullif(
    trim(both '_' from regexp_replace(
      lower(coalesce(new.raw_user_meta_data ->> 'username', '')),
      '[^a-z0-9_]+',
      '_',
      'g'
    )),
    ''
  );

  if profile_username is null then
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

drop trigger if exists caspian_sync_auth_profile on auth.users;
create trigger caspian_sync_auth_profile
  after insert on auth.users
  for each row execute function public.caspian_sync_auth_profile();

insert into public.profiles (id, username, full_name, avatar_url)
select
  u.id,
  coalesce(
    nullif(
      trim(both '_' from regexp_replace(
        lower(coalesce(u.raw_user_meta_data ->> 'username', '')),
        '[^a-z0-9_]+',
        '_',
        'g'
      )),
      ''
    ),
    'member_' || left(replace(u.id::text, '-', ''), 12)
  ),
  coalesce(
    nullif(u.raw_user_meta_data ->> 'name', ''),
    nullif(u.raw_user_meta_data ->> 'full_name', '')
  ),
  coalesce(
    nullif(u.raw_user_meta_data ->> 'avatar_url', ''),
    nullif(u.raw_user_meta_data ->> 'picture', '')
  )
from auth.users u
on conflict (id) do nothing;

create table if not exists public.posts (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  username text not null,
  avatar_url text,
  media_paths text[] not null check (cardinality(media_paths) between 1 and 10),
  caption text not null default '' check (char_length(caption) <= 2200),
  location text check (location is null or char_length(location) <= 120),
  likes_count integer not null default 0 check (likes_count >= 0),
  comments_count integer not null default 0 check (comments_count >= 0),
  created_at timestamptz not null default now()
);

create index if not exists posts_created_at_idx on public.posts (created_at desc);
create index if not exists posts_user_created_at_idx on public.posts (user_id, created_at desc);

alter table public.posts enable row level security;

drop policy if exists "Authenticated users can read posts" on public.posts;
create policy "Authenticated users can read posts"
  on public.posts for select to authenticated
  using (auth.uid() is not null);

drop policy if exists "Users can create their own posts" on public.posts;
create policy "Users can create their own posts"
  on public.posts for insert to authenticated
  with check (
    user_id = auth.uid()
    and exists (
      select 1 from public.profiles p
      where p.id = auth.uid() and p.username = posts.username
    )
    and not exists (
      select 1
      from unnest(media_paths) as paths(path)
      where path !~ ('^' || auth.uid()::text || '/posts/[^/]+$')
    )
    and likes_count = 0
    and comments_count = 0
  );

drop policy if exists "Users can delete their own posts" on public.posts;
create policy "Users can delete their own posts"
  on public.posts for delete to authenticated
  using (user_id = auth.uid());

grant select, insert, delete on public.posts to authenticated;

create table if not exists public.post_likes (
  post_id uuid not null references public.posts(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (post_id, user_id)
);

create index if not exists post_likes_user_idx on public.post_likes (user_id, post_id);

alter table public.post_likes enable row level security;

drop policy if exists "Users can read their own post likes" on public.post_likes;
create policy "Users can read their own post likes"
  on public.post_likes for select to authenticated
  using (user_id = auth.uid());

drop policy if exists "Users can like posts as themselves" on public.post_likes;
create policy "Users can like posts as themselves"
  on public.post_likes for insert to authenticated
  with check (user_id = auth.uid());

drop policy if exists "Users can unlike their own likes" on public.post_likes;
create policy "Users can unlike their own likes"
  on public.post_likes for delete to authenticated
  using (user_id = auth.uid());

grant select, insert, delete on public.post_likes to authenticated;

create or replace function public.caspian_update_post_likes_count()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  if tg_op = 'INSERT' then
    update public.posts set likes_count = likes_count + 1 where id = new.post_id;
    return new;
  end if;

  update public.posts set likes_count = greatest(likes_count - 1, 0) where id = old.post_id;
  return old;
end;
$$;

drop trigger if exists caspian_post_likes_count on public.post_likes;
create trigger caspian_post_likes_count
  after insert or delete on public.post_likes
  for each row execute function public.caspian_update_post_likes_count();

create table if not exists public.post_comments (
  id uuid primary key default gen_random_uuid(),
  post_id uuid not null references public.posts(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  username text not null,
  avatar_url text,
  body text not null check (char_length(trim(body)) between 1 and 2000),
  created_at timestamptz not null default now()
);

create index if not exists post_comments_post_created_idx
  on public.post_comments (post_id, created_at asc);

alter table public.post_comments enable row level security;

drop policy if exists "Authenticated users can read post comments" on public.post_comments;
create policy "Authenticated users can read post comments"
  on public.post_comments for select to authenticated
  using (auth.uid() is not null);

drop policy if exists "Users can comment as themselves" on public.post_comments;
create policy "Users can comment as themselves"
  on public.post_comments for insert to authenticated
  with check (
    user_id = auth.uid()
    and char_length(trim(body)) between 1 and 2000
    and exists (
      select 1 from public.profiles p
      where p.id = auth.uid() and p.username = post_comments.username
    )
  );

drop policy if exists "Users can delete their own comments" on public.post_comments;
create policy "Users can delete their own comments"
  on public.post_comments for delete to authenticated
  using (user_id = auth.uid());

grant select, insert, delete on public.post_comments to authenticated;

create or replace function public.caspian_update_post_comments_count()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  if tg_op = 'INSERT' then
    update public.posts set comments_count = comments_count + 1 where id = new.post_id;
    return new;
  end if;

  update public.posts set comments_count = greatest(comments_count - 1, 0) where id = old.post_id;
  return old;
end;
$$;

drop trigger if exists caspian_post_comments_count on public.post_comments;
create trigger caspian_post_comments_count
  after insert or delete on public.post_comments
  for each row execute function public.caspian_update_post_comments_count();

create table if not exists public.post_saves (
  post_id uuid not null references public.posts(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (post_id, user_id)
);

alter table public.post_saves enable row level security;

drop policy if exists "Users can read their own saved posts" on public.post_saves;
create policy "Users can read their own saved posts"
  on public.post_saves for select to authenticated
  using (user_id = auth.uid());

drop policy if exists "Users can save posts as themselves" on public.post_saves;
create policy "Users can save posts as themselves"
  on public.post_saves for insert to authenticated
  with check (user_id = auth.uid());

drop policy if exists "Users can unsave their own posts" on public.post_saves;
create policy "Users can unsave their own posts"
  on public.post_saves for delete to authenticated
  using (user_id = auth.uid());

grant select, insert, delete on public.post_saves to authenticated;

create table if not exists public.user_follows (
  follower_id uuid not null references auth.users(id) on delete cascade,
  following_id uuid not null references auth.users(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (follower_id, following_id),
  check (follower_id <> following_id)
);

alter table public.user_follows enable row level security;

drop policy if exists "Users can read their own follows" on public.user_follows;
create policy "Users can read their own follows"
  on public.user_follows for select to authenticated
  using (follower_id = auth.uid());

drop policy if exists "Users can follow as themselves" on public.user_follows;
create policy "Users can follow as themselves"
  on public.user_follows for insert to authenticated
  with check (follower_id = auth.uid() and follower_id <> following_id);

drop policy if exists "Users can unfollow as themselves" on public.user_follows;
create policy "Users can unfollow as themselves"
  on public.user_follows for delete to authenticated
  using (follower_id = auth.uid());

grant select, insert, delete on public.user_follows to authenticated;

create table if not exists public.user_favorites (
  user_id uuid not null references auth.users(id) on delete cascade,
  favorite_id uuid not null references auth.users(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (user_id, favorite_id),
  check (user_id <> favorite_id)
);

alter table public.user_favorites enable row level security;

drop policy if exists "Users can read their own favorites" on public.user_favorites;
create policy "Users can read their own favorites"
  on public.user_favorites for select to authenticated
  using (user_id = auth.uid());

drop policy if exists "Users can add their own favorites" on public.user_favorites;
create policy "Users can add their own favorites"
  on public.user_favorites for insert to authenticated
  with check (user_id = auth.uid() and user_id <> favorite_id);

drop policy if exists "Users can remove their own favorites" on public.user_favorites;
create policy "Users can remove their own favorites"
  on public.user_favorites for delete to authenticated
  using (user_id = auth.uid());

grant select, insert, delete on public.user_favorites to authenticated;

create table if not exists public.stories (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  username text not null,
  avatar_url text,
  media_path text not null,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null default (now() + interval '24 hours'),
  check (expires_at > created_at),
  check (media_path ~ ('^' || user_id::text || '/stories/[^/]+$'))
);

create index if not exists stories_expires_created_idx
  on public.stories (expires_at, created_at desc);

alter table public.stories enable row level security;

drop policy if exists "Authenticated users can read active stories" on public.stories;
create policy "Authenticated users can read active stories"
  on public.stories for select to authenticated
  using (expires_at > now());

drop policy if exists "Users can create their own stories" on public.stories;
create policy "Users can create their own stories"
  on public.stories for insert to authenticated
  with check (
    user_id = auth.uid()
    and expires_at > now()
    and expires_at <= now() + interval '24 hours 5 minutes'
    and exists (
      select 1 from public.profiles p
      where p.id = auth.uid() and p.username = stories.username
    )
  );

drop policy if exists "Users can delete their own stories" on public.stories;
create policy "Users can delete their own stories"
  on public.stories for delete to authenticated
  using (user_id = auth.uid());

grant select, insert, delete on public.stories to authenticated;

create table if not exists public.story_views (
  story_id uuid not null references public.stories(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  viewed_at timestamptz not null default now(),
  primary key (story_id, user_id)
);

alter table public.story_views enable row level security;

drop policy if exists "Users can read their own story views" on public.story_views;
create policy "Users can read their own story views"
  on public.story_views for select to authenticated
  using (user_id = auth.uid());

drop policy if exists "Users can mark active stories viewed" on public.story_views;
create policy "Users can mark active stories viewed"
  on public.story_views for insert to authenticated
  with check (
    user_id = auth.uid()
    and exists (
      select 1 from public.stories s
      where s.id = story_views.story_id and s.expires_at > now()
    )
  );

grant select, insert on public.story_views to authenticated;

create table if not exists public.story_reactions (
  story_id uuid not null references public.stories(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  emoji text not null check (emoji in ('❤️', '🔥', '😂', '👏')),
  created_at timestamptz not null default now(),
  primary key (story_id, user_id)
);

alter table public.story_reactions enable row level security;

drop policy if exists "Users can read their own story reactions" on public.story_reactions;
create policy "Users can read their own story reactions"
  on public.story_reactions for select to authenticated
  using (user_id = auth.uid());

drop policy if exists "Users can react to active stories" on public.story_reactions;
create policy "Users can react to active stories"
  on public.story_reactions for insert to authenticated
  with check (
    user_id = auth.uid()
    and exists (
      select 1 from public.stories s
      where s.id = story_reactions.story_id and s.expires_at > now()
    )
  );

drop policy if exists "Users can update their own story reactions" on public.story_reactions;
create policy "Users can update their own story reactions"
  on public.story_reactions for update to authenticated
  using (user_id = auth.uid())
  with check (
    user_id = auth.uid()
    and exists (
      select 1 from public.stories s
      where s.id = story_reactions.story_id and s.expires_at > now()
    )
  );

grant select, insert, update on public.story_reactions to authenticated;

create table if not exists public.story_replies (
  id uuid primary key default gen_random_uuid(),
  story_id uuid not null references public.stories(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  username text not null,
  avatar_url text,
  body text not null check (char_length(trim(body)) between 1 and 500),
  created_at timestamptz not null default now()
);

create index if not exists story_replies_story_created_idx
  on public.story_replies (story_id, created_at asc);

alter table public.story_replies enable row level security;

drop policy if exists "Story owners and reply authors can read replies" on public.story_replies;
create policy "Story owners and reply authors can read replies"
  on public.story_replies for select to authenticated
  using (
    user_id = auth.uid()
    or exists (
      select 1 from public.stories s
      where s.id = story_replies.story_id and s.user_id = auth.uid()
    )
  );

drop policy if exists "Users can reply to active stories as themselves" on public.story_replies;
create policy "Users can reply to active stories as themselves"
  on public.story_replies for insert to authenticated
  with check (
    user_id = auth.uid()
    and char_length(trim(body)) between 1 and 500
    and exists (
      select 1 from public.profiles p
      where p.id = auth.uid() and p.username = story_replies.username
    )
    and exists (
      select 1 from public.stories s
      where s.id = story_replies.story_id
        and s.expires_at > now()
        and s.user_id <> auth.uid()
    )
  );

grant select, insert on public.story_replies to authenticated;

update public.posts p
set likes_count = (select count(*) from public.post_likes l where l.post_id = p.id),
    comments_count = (select count(*) from public.post_comments c where c.post_id = p.id);

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'social-media',
  'social-media',
  true,
  10485760,
  array['image/jpeg', 'image/png', 'image/webp', 'image/gif']
)
on conflict (id) do update
  set public = excluded.public,
      file_size_limit = excluded.file_size_limit,
      allowed_mime_types = excluded.allowed_mime_types;

drop policy if exists "Public can read social media" on storage.objects;
create policy "Public can read social media"
  on storage.objects for select to public
  using (bucket_id = 'social-media');

drop policy if exists "Users can upload their own social media" on storage.objects;
create policy "Users can upload their own social media"
  on storage.objects for insert to authenticated
  with check (
    bucket_id = 'social-media'
    and (storage.foldername(name))[1] = auth.uid()::text
    and (storage.foldername(name))[2] in ('posts', 'stories')
  );

drop policy if exists "Users can delete their own social media" on storage.objects;
create policy "Users can delete their own social media"
  on storage.objects for delete to authenticated
  using (
    bucket_id = 'social-media'
    and (storage.foldername(name))[1] = auth.uid()::text
  );

do $$
declare
  target_table text;
begin
  foreach target_table in array array['posts', 'stories']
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
end
$$;
