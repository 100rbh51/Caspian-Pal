create extension if not exists pgcrypto;

alter table public.profiles
  add column if not exists bio text,
  add column if not exists website text,
  add column if not exists category text,
  add column if not exists is_private boolean not null default false,
  add column if not exists profile_note text,
  add column if not exists note_expires_at timestamptz,
  add column if not exists profile_song text,
  add column if not exists pinned_post_ids uuid[] not null default '{}';

create table if not exists public.follows (
  follower_id uuid not null references auth.users(id) on delete cascade,
  following_id uuid not null references auth.users(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (follower_id, following_id),
  check (follower_id <> following_id)
);

alter table public.follows
  add column if not exists follower_id uuid references auth.users(id) on delete cascade,
  add column if not exists following_id uuid references auth.users(id) on delete cascade,
  add column if not exists created_at timestamptz not null default now();

create unique index if not exists follows_pair_unique_idx
  on public.follows (follower_id, following_id);
create index if not exists follows_following_idx
  on public.follows (following_id, created_at desc);

create table if not exists public.story_highlights (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  title text not null check (char_length(trim(title)) between 1 and 32),
  story_ids uuid[] not null default '{}',
  cover_path text,
  created_at timestamptz not null default now()
);

alter table public.story_highlights
  add column if not exists id uuid default gen_random_uuid(),
  add column if not exists user_id uuid references auth.users(id) on delete cascade,
  add column if not exists title text not null default 'Highlight',
  add column if not exists story_ids uuid[] not null default '{}',
  add column if not exists cover_path text,
  add column if not exists created_at timestamptz not null default now();

update public.story_highlights set id = gen_random_uuid() where id is null;
alter table public.story_highlights
  alter column id set default gen_random_uuid(),
  alter column id set not null;
create unique index if not exists story_highlights_id_unique_idx
  on public.story_highlights (id);

create index if not exists story_highlights_owner_idx
  on public.story_highlights (user_id, created_at);

create table if not exists public.saved_posts (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  post_id uuid references public.posts(id) on delete cascade,
  reel_id uuid references public.reels(id) on delete cascade,
  created_at timestamptz not null default now(),
  check ((post_id is null) <> (reel_id is null))
);

alter table public.saved_posts
  add column if not exists id uuid default gen_random_uuid(),
  add column if not exists user_id uuid references auth.users(id) on delete cascade,
  add column if not exists post_id uuid references public.posts(id) on delete cascade,
  add column if not exists reel_id uuid references public.reels(id) on delete cascade,
  add column if not exists created_at timestamptz not null default now();

update public.saved_posts set id = gen_random_uuid() where id is null;
alter table public.saved_posts
  alter column id set default gen_random_uuid(),
  alter column id set not null;
create unique index if not exists saved_posts_id_unique_idx
  on public.saved_posts (id);

create unique index if not exists saved_posts_user_post_unique_idx
  on public.saved_posts (user_id, post_id) where post_id is not null;
create unique index if not exists saved_posts_user_reel_unique_idx
  on public.saved_posts (user_id, reel_id) where reel_id is not null;
create index if not exists saved_posts_user_created_idx
  on public.saved_posts (user_id, created_at desc);

create table if not exists public.archived_posts (
  user_id uuid not null references auth.users(id) on delete cascade,
  post_id uuid not null references public.posts(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (user_id, post_id)
);

alter table public.archived_posts
  add column if not exists user_id uuid references auth.users(id) on delete cascade,
  add column if not exists post_id uuid references public.posts(id) on delete cascade,
  add column if not exists created_at timestamptz not null default now();

create table if not exists public.reposts (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  post_id uuid not null references public.posts(id) on delete cascade,
  created_at timestamptz not null default now(),
  unique (user_id, post_id)
);

alter table public.reposts
  add column if not exists id uuid default gen_random_uuid(),
  add column if not exists user_id uuid references auth.users(id) on delete cascade,
  add column if not exists post_id uuid references public.posts(id) on delete cascade,
  add column if not exists created_at timestamptz not null default now();

update public.reposts set id = gen_random_uuid() where id is null;
alter table public.reposts
  alter column id set default gen_random_uuid(),
  alter column id set not null;
create unique index if not exists reposts_id_unique_idx
  on public.reposts (id);

create table if not exists public.post_tags (
  post_id uuid not null references public.posts(id) on delete cascade,
  tagged_user_id uuid not null references auth.users(id) on delete cascade,
  created_by uuid not null references auth.users(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (post_id, tagged_user_id)
);

alter table public.post_tags
  add column if not exists post_id uuid references public.posts(id) on delete cascade,
  add column if not exists tagged_user_id uuid references auth.users(id) on delete cascade,
  add column if not exists created_by uuid references auth.users(id) on delete cascade,
  add column if not exists created_at timestamptz not null default now();

create index if not exists post_tags_user_idx on public.post_tags (tagged_user_id, created_at desc);
create unique index if not exists post_tags_pair_unique_idx on public.post_tags (post_id, tagged_user_id);

create table if not exists public.blocked_users (
  user_id uuid not null references auth.users(id) on delete cascade,
  blocked_user_id uuid not null references auth.users(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (user_id, blocked_user_id),
  check (user_id <> blocked_user_id)
);

alter table public.blocked_users
  add column if not exists user_id uuid references auth.users(id) on delete cascade,
  add column if not exists blocked_user_id uuid references auth.users(id) on delete cascade,
  add column if not exists created_at timestamptz not null default now();

create table if not exists public.close_friends (
  user_id uuid not null references auth.users(id) on delete cascade,
  close_friend_id uuid not null references auth.users(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (user_id, close_friend_id),
  check (user_id <> close_friend_id)
);

alter table public.close_friends
  add column if not exists user_id uuid references auth.users(id) on delete cascade,
  add column if not exists close_friend_id uuid references auth.users(id) on delete cascade,
  add column if not exists created_at timestamptz not null default now();

create unique index if not exists archived_posts_pair_unique_idx
  on public.archived_posts (user_id, post_id);
create unique index if not exists reposts_pair_unique_idx
  on public.reposts (user_id, post_id);
create unique index if not exists blocked_users_pair_unique_idx
  on public.blocked_users (user_id, blocked_user_id);
create unique index if not exists close_friends_pair_unique_idx
  on public.close_friends (user_id, close_friend_id);

alter table public.stories
  add column if not exists is_close_friends boolean not null default false;

alter table public.follows enable row level security;
alter table public.story_highlights enable row level security;
alter table public.saved_posts enable row level security;
alter table public.archived_posts enable row level security;
alter table public.reposts enable row level security;
alter table public.post_tags enable row level security;
alter table public.blocked_users enable row level security;
alter table public.close_friends enable row level security;

drop policy if exists "Authenticated users can read follows" on public.follows;
create policy "Authenticated users can read follows"
  on public.follows for select to authenticated
  using (auth.uid() is not null);
drop policy if exists "Users can follow as themselves" on public.follows;
create policy "Users can follow as themselves"
  on public.follows for insert to authenticated
  with check (follower_id = auth.uid() and follower_id <> following_id);
drop policy if exists "Users can remove their follows or followers" on public.follows;
create policy "Users can remove their follows or followers"
  on public.follows for delete to authenticated
  using (follower_id = auth.uid() or following_id = auth.uid());
grant select, insert, delete on public.follows to authenticated;

drop policy if exists "Users can read their own story highlights" on public.story_highlights;
create policy "Users can read their own story highlights"
  on public.story_highlights for select to authenticated
  using (user_id = auth.uid());
drop policy if exists "Users can create their own story highlights" on public.story_highlights;
create policy "Users can create their own story highlights"
  on public.story_highlights for insert to authenticated
  with check (
    user_id = auth.uid()
    and char_length(trim(title)) between 1 and 32
    and cardinality(story_ids) between 1 and 100
    and (cover_path is null or cover_path ~ ('^' || auth.uid()::text || '/highlights/[^/]+$'))
  );
drop policy if exists "Users can update their own story highlights" on public.story_highlights;
create policy "Users can update their own story highlights"
  on public.story_highlights for update to authenticated
  using (user_id = auth.uid())
  with check (user_id = auth.uid());
drop policy if exists "Users can delete their own story highlights" on public.story_highlights;
create policy "Users can delete their own story highlights"
  on public.story_highlights for delete to authenticated
  using (user_id = auth.uid());
grant select, insert, update, delete on public.story_highlights to authenticated;

drop policy if exists "Users can read their own saved posts" on public.saved_posts;
create policy "Users can read their own saved posts"
  on public.saved_posts for select to authenticated
  using (user_id = auth.uid());
drop policy if exists "Users can save content as themselves" on public.saved_posts;
create policy "Users can save content as themselves"
  on public.saved_posts for insert to authenticated
  with check (
    user_id = auth.uid()
    and ((post_id is not null) <> (reel_id is not null))
  );
drop policy if exists "Users can unsave their own content" on public.saved_posts;
create policy "Users can unsave their own content"
  on public.saved_posts for delete to authenticated
  using (user_id = auth.uid());
grant select, insert, delete on public.saved_posts to authenticated;

drop policy if exists "Users can read their own archived posts" on public.archived_posts;
create policy "Users can read their own archived posts"
  on public.archived_posts for select to authenticated
  using (user_id = auth.uid());
drop policy if exists "Users can archive their own posts" on public.archived_posts;
create policy "Users can archive their own posts"
  on public.archived_posts for insert to authenticated
  with check (user_id = auth.uid() and exists (select 1 from public.posts p where p.id = post_id and p.user_id = auth.uid()));
drop policy if exists "Users can restore their own archived posts" on public.archived_posts;
create policy "Users can restore their own archived posts"
  on public.archived_posts for delete to authenticated
  using (user_id = auth.uid());
grant select, insert, delete on public.archived_posts to authenticated;

drop policy if exists "Authenticated users can read reposts" on public.reposts;
create policy "Authenticated users can read reposts"
  on public.reposts for select to authenticated
  using (auth.uid() is not null);
drop policy if exists "Users can create their own reposts" on public.reposts;
create policy "Users can create their own reposts"
  on public.reposts for insert to authenticated
  with check (user_id = auth.uid());
drop policy if exists "Users can delete their own reposts" on public.reposts;
create policy "Users can delete their own reposts"
  on public.reposts for delete to authenticated
  using (user_id = auth.uid());
grant select, insert, delete on public.reposts to authenticated;

drop policy if exists "Authenticated users can read post tags" on public.post_tags;
create policy "Authenticated users can read post tags"
  on public.post_tags for select to authenticated
  using (auth.uid() is not null);
drop policy if exists "Users can create post tags" on public.post_tags;
create policy "Users can create post tags"
  on public.post_tags for insert to authenticated
  with check (created_by = auth.uid());
drop policy if exists "Users can remove post tags" on public.post_tags;
create policy "Users can remove post tags"
  on public.post_tags for delete to authenticated
  using (created_by = auth.uid() or tagged_user_id = auth.uid());
grant select, insert, delete on public.post_tags to authenticated;

drop policy if exists "Users can read their own blocked users" on public.blocked_users;
create policy "Users can read their own blocked users"
  on public.blocked_users for select to authenticated
  using (user_id = auth.uid());
drop policy if exists "Users can block others" on public.blocked_users;
create policy "Users can block others"
  on public.blocked_users for insert to authenticated
  with check (user_id = auth.uid() and user_id <> blocked_user_id);
drop policy if exists "Users can unblock others" on public.blocked_users;
create policy "Users can unblock others"
  on public.blocked_users for delete to authenticated
  using (user_id = auth.uid());
grant select, insert, delete on public.blocked_users to authenticated;

drop policy if exists "Users can manage their close friends" on public.close_friends;
create policy "Users can manage their close friends"
  on public.close_friends for all to authenticated
  using (user_id = auth.uid())
  with check (user_id = auth.uid() and user_id <> close_friend_id);
grant select, insert, update, delete on public.close_friends to authenticated;

create or replace function public.caspian_sync_profile_social_fields()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  if new.username is distinct from old.username or new.avatar_url is distinct from old.avatar_url then
    update public.posts
    set username = new.username, avatar_url = new.avatar_url
    where user_id = new.id;
    update public.reels
    set username = new.username, avatar_url = new.avatar_url
    where user_id = new.id;
  end if;
  return new;
end;
$$;

drop trigger if exists caspian_sync_profile_social_fields on public.profiles;
create trigger caspian_sync_profile_social_fields
  after update of username, avatar_url on public.profiles
  for each row execute function public.caspian_sync_profile_social_fields();

create or replace function public.caspian_sync_follows()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  if pg_trigger_depth() > 1 then
    if tg_op = 'DELETE' then
      return old;
    end if;
    return new;
  end if;
  if tg_table_name = 'user_follows' then
    if tg_op = 'INSERT' then
      insert into public.follows (follower_id, following_id, created_at)
      values (new.follower_id, new.following_id, new.created_at)
      on conflict do nothing;
      return new;
    end if;
    delete from public.follows
    where follower_id = old.follower_id and following_id = old.following_id;
    return old;
  end if;
  if tg_op = 'INSERT' then
    insert into public.user_follows (follower_id, following_id, created_at)
    values (new.follower_id, new.following_id, new.created_at)
    on conflict do nothing;
    return new;
  end if;
  delete from public.user_follows
  where follower_id = old.follower_id and following_id = old.following_id;
  return old;
end;
$$;

insert into public.follows (follower_id, following_id, created_at)
select follower_id, following_id, created_at from public.user_follows
on conflict do nothing;

drop trigger if exists caspian_sync_follows_from_legacy on public.user_follows;
create trigger caspian_sync_follows_from_legacy
  after insert or delete on public.user_follows
  for each row execute function public.caspian_sync_follows();
drop trigger if exists caspian_sync_follows_to_legacy on public.follows;
create trigger caspian_sync_follows_to_legacy
  after insert or delete on public.follows
  for each row execute function public.caspian_sync_follows();

create or replace function public.caspian_sync_saved_posts()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  if pg_trigger_depth() > 1 then
    if tg_op = 'DELETE' then
      return old;
    end if;
    return new;
  end if;
  if tg_table_name = 'post_saves' then
    if tg_op = 'INSERT' then
      insert into public.saved_posts (user_id, post_id, created_at)
      values (new.user_id, new.post_id, new.created_at)
      on conflict do nothing;
      return new;
    end if;
    delete from public.saved_posts where user_id = old.user_id and post_id = old.post_id;
    return old;
  end if;
  if tg_table_name = 'reel_saves' then
    if tg_op = 'INSERT' then
      insert into public.saved_posts (user_id, reel_id, created_at)
      values (new.user_id, new.reel_id, new.created_at)
      on conflict do nothing;
      return new;
    end if;
    delete from public.saved_posts where user_id = old.user_id and reel_id = old.reel_id;
    return old;
  end if;
  if tg_op = 'INSERT' then
    if new.post_id is not null then
      insert into public.post_saves (post_id, user_id, created_at)
      values (new.post_id, new.user_id, new.created_at)
      on conflict do nothing;
    else
      insert into public.reel_saves (reel_id, user_id, created_at)
      values (new.reel_id, new.user_id, new.created_at)
      on conflict do nothing;
    end if;
    return new;
  end if;
  if old.post_id is not null then
    delete from public.post_saves where post_id = old.post_id and user_id = old.user_id;
  else
    delete from public.reel_saves where reel_id = old.reel_id and user_id = old.user_id;
  end if;
  return old;
end;
$$;

insert into public.saved_posts (user_id, post_id, created_at)
select user_id, post_id, created_at from public.post_saves
on conflict do nothing;
insert into public.saved_posts (user_id, reel_id, created_at)
select user_id, reel_id, created_at from public.reel_saves
on conflict do nothing;

drop trigger if exists caspian_sync_saved_posts_from_posts on public.post_saves;
create trigger caspian_sync_saved_posts_from_posts
  after insert or delete on public.post_saves
  for each row execute function public.caspian_sync_saved_posts();
drop trigger if exists caspian_sync_saved_posts_from_reels on public.reel_saves;
create trigger caspian_sync_saved_posts_from_reels
  after insert or delete on public.reel_saves
  for each row execute function public.caspian_sync_saved_posts();
drop trigger if exists caspian_sync_saved_posts_to_legacy on public.saved_posts;
create trigger caspian_sync_saved_posts_to_legacy
  after insert or delete on public.saved_posts
  for each row execute function public.caspian_sync_saved_posts();

drop policy if exists "Authenticated users can read posts" on public.posts;
create policy "Authenticated users can read posts"
  on public.posts for select to authenticated
  using (
    auth.uid() is not null
    and (
      user_id = auth.uid()
      or (
        not exists (
          select 1 from public.blocked_users b
          where (b.user_id = auth.uid() and b.blocked_user_id = posts.user_id)
             or (b.user_id = posts.user_id and b.blocked_user_id = auth.uid())
        )
        and
        exists (
          select 1 from public.profiles p
          where p.id = posts.user_id
            and (
              p.is_private = false
              or exists (
                select 1 from public.follows f
                where f.follower_id = auth.uid() and f.following_id = posts.user_id
              )
            )
        )
      )
    )
  );

drop policy if exists "Authenticated users can read reels" on public.reels;
create policy "Authenticated users can read reels"
  on public.reels for select to authenticated
  using (
    auth.uid() is not null
    and (
      user_id = auth.uid()
      or exists (
        select 1 from public.profiles p
        where p.id = reels.user_id
          and not exists (
            select 1 from public.blocked_users b
            where (b.user_id = auth.uid() and b.blocked_user_id = reels.user_id)
               or (b.user_id = reels.user_id and b.blocked_user_id = auth.uid())
          )
          and (
            (p.is_private = false and (
              not reels.trial_reel
              or not exists (
                select 1 from public.follows f
                where f.follower_id = auth.uid() and f.following_id = reels.user_id
              )
            ))
            or (
              p.is_private = true
              and exists (
                select 1 from public.follows f
                where f.follower_id = auth.uid() and f.following_id = reels.user_id
              )
            )
          )
      )
    )
  );

drop policy if exists "Authenticated users can read active stories" on public.stories;
create policy "Authenticated users can read active stories"
  on public.stories for select to authenticated
  using (
    user_id = auth.uid()
    or (
      expires_at > now()
      and (
        exists (
          select 1 from public.profiles p
          where p.id = stories.user_id and p.is_private = false
        )
        or exists (
          select 1 from public.follows f
          where f.follower_id = auth.uid() and f.following_id = stories.user_id
        )
      )
      and not exists (
        select 1 from public.blocked_users b
        where (b.user_id = auth.uid() and b.blocked_user_id = stories.user_id)
           or (b.user_id = stories.user_id and b.blocked_user_id = auth.uid())
      )
      and (
        is_close_friends = false
        or exists (
          select 1 from public.close_friends c
          where c.user_id = stories.user_id and c.close_friend_id = auth.uid()
        )
      )
    )
  );

drop policy if exists "Authenticated users can read post comments" on public.post_comments;
create policy "Authenticated users can read post comments"
  on public.post_comments for select to authenticated
  using (exists (select 1 from public.posts p where p.id = post_comments.post_id));

drop policy if exists "Authenticated users can read reel comments" on public.reel_comments;
create policy "Authenticated users can read reel comments"
  on public.reel_comments for select to authenticated
  using (exists (select 1 from public.reels r where r.id = reel_comments.reel_id));

drop policy if exists "Users can upload their own social media" on storage.objects;
create policy "Users can upload their own social media"
  on storage.objects for insert to authenticated
  with check (
    bucket_id = 'social-media'
    and (storage.foldername(name))[1] = auth.uid()::text
    and (storage.foldername(name))[2] in ('posts', 'stories', 'avatars', 'highlights')
  );

do $$
declare
  target_table text;
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    foreach target_table in array array['follows', 'story_highlights', 'saved_posts', 'archived_posts', 'reposts', 'post_tags', 'blocked_users', 'close_friends']
    loop
      if to_regclass('public.' || target_table) is not null
        and not exists (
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
