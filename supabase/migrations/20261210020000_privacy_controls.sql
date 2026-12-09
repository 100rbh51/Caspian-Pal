create extension if not exists pgcrypto;

alter table public.profiles
  add column if not exists privacy_settings jsonb not null default '{}'::jsonb,
  add column if not exists blocked_users uuid[] not null default '{}',
  add column if not exists restricted_users uuid[] not null default '{}',
  add column if not exists muted_users uuid[] not null default '{}',
  add column if not exists close_friends uuid[] not null default '{}',
  add column if not exists hidden_words text[] not null default '{}';

alter table public.follows
  add column if not exists status text not null default 'accepted';

update public.follows
set status = 'accepted'
where status is null or status not in ('pending', 'accepted');

alter table public.follows
  alter column status set default 'accepted',
  alter column status set not null;

update public.profiles p
set blocked_users = array(
  select distinct target_id
  from unnest(
    coalesce(p.blocked_users, '{}'::uuid[])
    || coalesce((
      select array_agg(b.blocked_user_id)
      from public.blocked_users b
      where b.user_id = p.id
    ), '{}'::uuid[])
  ) as blocked(target_id)
);

update public.profiles p
set close_friends = array(
  select distinct friend_id
  from unnest(
    coalesce(p.close_friends, '{}'::uuid[])
    || coalesce((
      select array_agg(cf.close_friend_id)
      from public.close_friends cf
      where cf.user_id = p.id
    ), '{}'::uuid[])
  ) as friends(friend_id)
);

do $$
begin
  if not exists (
    select 1 from pg_constraint
    where conname = 'follows_status_check'
      and conrelid = 'public.follows'::regclass
  ) then
    alter table public.follows
      add constraint follows_status_check check (status in ('pending', 'accepted'));
  end if;
end
$$;

create table if not exists public.direct_messages (
  id uuid primary key default gen_random_uuid(),
  sender_id uuid not null references auth.users(id) on delete cascade,
  recipient_id uuid not null references auth.users(id) on delete cascade,
  body text not null check (char_length(trim(body)) between 1 and 2000),
  shared_post_id uuid references public.posts(id) on delete set null,
  read_at timestamptz,
  created_at timestamptz not null default now(),
  check (sender_id <> recipient_id)
);

alter table public.direct_messages
  add column if not exists id uuid default gen_random_uuid(),
  add column if not exists sender_id uuid references auth.users(id) on delete cascade,
  add column if not exists recipient_id uuid references auth.users(id) on delete cascade,
  add column if not exists body text not null default '',
  add column if not exists shared_post_id uuid references public.posts(id) on delete set null,
  add column if not exists read_at timestamptz,
  add column if not exists created_at timestamptz not null default now();

create index if not exists direct_messages_sender_created_idx
  on public.direct_messages (sender_id, created_at desc);
create index if not exists direct_messages_recipient_created_idx
  on public.direct_messages (recipient_id, created_at desc);
create index if not exists direct_messages_conversation_idx
  on public.direct_messages (sender_id, recipient_id, created_at);

alter table public.direct_messages enable row level security;

drop policy if exists "Participants can read direct messages" on public.direct_messages;
create policy "Participants can read direct messages"
  on public.direct_messages for select to authenticated
  using (
    (auth.uid() = sender_id or auth.uid() = recipient_id)
    and not exists (
      select 1
      from public.profiles viewer_profile, public.profiles other_profile
      where viewer_profile.id = auth.uid()
        and other_profile.id = case
          when auth.uid() = sender_id then recipient_id
          else sender_id
        end
        and (
          viewer_profile.blocked_users @> array[other_profile.id]
          or other_profile.blocked_users @> array[auth.uid()]
          or exists (
            select 1 from public.blocked_users b
            where (b.user_id = auth.uid() and b.blocked_user_id = other_profile.id)
               or (b.user_id = other_profile.id and b.blocked_user_id = auth.uid())
          )
        )
      )
  );
drop policy if exists "Users can send direct messages" on public.direct_messages;
create policy "Users can send direct messages"
  on public.direct_messages for insert to authenticated
  with check (
    sender_id = auth.uid()
    and recipient_id <> auth.uid()
    and char_length(trim(body)) between 1 and 2000
    and exists (
      select 1
      from public.profiles sender_profile, public.profiles recipient_profile
      where sender_profile.id = auth.uid()
        and recipient_profile.id = recipient_id
        and not (
          sender_profile.blocked_users @> array[recipient_id]
          or recipient_profile.blocked_users @> array[auth.uid()]
          or exists (
            select 1 from public.blocked_users b
            where (b.user_id = auth.uid() and b.blocked_user_id = recipient_id)
               or (b.user_id = recipient_id and b.blocked_user_id = auth.uid())
          )
        )
    )
  );
drop policy if exists "Recipients can mark direct messages as read" on public.direct_messages;
create policy "Recipients can mark direct messages as read"
  on public.direct_messages for update to authenticated
  using (
    recipient_id = auth.uid()
    and coalesce((select p.privacy_settings ->> 'read_receipts' from public.profiles p where p.id = auth.uid()), 'true') <> 'false'
  )
  with check (
    recipient_id = auth.uid()
    and read_at is not null
    and coalesce((select p.privacy_settings ->> 'read_receipts' from public.profiles p where p.id = auth.uid()), 'true') <> 'false'
  );
grant select, insert on public.direct_messages to authenticated;
grant update (read_at) on public.direct_messages to authenticated;

alter table public.post_comments
  add column if not exists is_hidden boolean not null default false;

create or replace function public.caspian_hide_comments_with_hidden_words()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  owner_words text[];
begin
  select p.hidden_words into owner_words
  from public.posts post
  join public.profiles p on p.id = post.user_id
  where post.id = new.post_id;

  if exists (
    select 1
    from unnest(coalesce(owner_words, '{}'::text[])) as word(value)
    where length(trim(word.value)) > 0
      and position(lower(trim(word.value)) in lower(new.body)) > 0
  ) then
    new.is_hidden := true;
  end if;
  return new;
end;
$$;

drop trigger if exists caspian_hide_comments_with_hidden_words on public.post_comments;
create trigger caspian_hide_comments_with_hidden_words
  before insert on public.post_comments
  for each row execute function public.caspian_hide_comments_with_hidden_words();

alter table public.reel_comments
  add column if not exists is_hidden boolean not null default false;

create or replace function public.caspian_hide_reel_comments_with_hidden_words()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  owner_words text[];
begin
  select p.hidden_words into owner_words
  from public.reels r
  join public.profiles p on p.id = r.user_id
  where r.id = new.reel_id;

  if exists (
    select 1
    from unnest(coalesce(owner_words, '{}'::text[])) as word(value)
    where length(trim(word.value)) > 0
      and position(lower(trim(word.value)) in lower(new.body)) > 0
  ) then
    new.is_hidden := true;
  end if;
  return new;
end;
$$;

drop trigger if exists caspian_hide_reel_comments_with_hidden_words on public.reel_comments;
create trigger caspian_hide_reel_comments_with_hidden_words
  before insert or update on public.reel_comments
  for each row execute function public.caspian_hide_reel_comments_with_hidden_words();

drop policy if exists "Authenticated users can read reel comments" on public.reel_comments;
create policy "Authenticated users can read reel comments"
  on public.reel_comments for select to authenticated
  using (
    user_id = auth.uid()
    or (
      not is_hidden
      and exists (
        select 1 from public.reels r
        where r.id = reel_comments.reel_id
          and not coalesce(
            (select p.restricted_users @> array[reel_comments.user_id]
             from public.profiles p where p.id = r.user_id),
            false
          )
      )
    )
  );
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
    and exists (
      select 1 from public.reels r
      where r.id = reel_comments.reel_id
        and (
          r.user_id = auth.uid()
          or coalesce(
            (select p.privacy_settings ->> 'who_can_comment' from public.profiles p where p.id = r.user_id),
            'everyone'
          ) = 'everyone'
          or (
            coalesce(
              (select p.privacy_settings ->> 'who_can_comment' from public.profiles p where p.id = r.user_id),
              'everyone'
            ) = 'people_you_follow'
            and exists (
              select 1 from public.follows f
              where f.follower_id = r.user_id and f.following_id = auth.uid() and f.status = 'accepted'
            )
          )
          or (
            coalesce(
              (select p.privacy_settings ->> 'who_can_comment' from public.profiles p where p.id = r.user_id),
              'everyone'
            ) = 'your_followers'
            and exists (
              select 1 from public.follows f
              where f.follower_id = auth.uid() and f.following_id = r.user_id and f.status = 'accepted'
            )
          )
        )
    )
  );

alter table public.post_tags
  add column if not exists status text not null default 'accepted';

update public.post_tags
set status = 'accepted'
where status is null or status not in ('pending', 'accepted');

do $$
begin
  if not exists (
    select 1 from pg_constraint
    where conname = 'post_tags_status_check'
      and conrelid = 'public.post_tags'::regclass
  ) then
    alter table public.post_tags
      add constraint post_tags_status_check check (status in ('pending', 'accepted'));
  end if;
end
$$;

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
      insert into public.follows (follower_id, following_id, created_at, status)
      values (new.follower_id, new.following_id, new.created_at, 'accepted')
      on conflict (follower_id, following_id) do nothing;
      return new;
    end if;
    delete from public.follows
    where follower_id = old.follower_id and following_id = old.following_id;
    return old;
  end if;

  if tg_op = 'DELETE' then
    delete from public.user_follows
    where follower_id = old.follower_id and following_id = old.following_id;
    return old;
  end if;

  if new.status = 'accepted' then
    insert into public.user_follows (follower_id, following_id, created_at)
    values (new.follower_id, new.following_id, new.created_at)
    on conflict (follower_id, following_id) do nothing;
  else
    delete from public.user_follows
    where follower_id = new.follower_id and following_id = new.following_id;
  end if;
  return new;
end;
$$;

drop trigger if exists caspian_sync_follows_from_legacy on public.user_follows;
create trigger caspian_sync_follows_from_legacy
  after insert or delete on public.user_follows
  for each row execute function public.caspian_sync_follows();
drop trigger if exists caspian_sync_follows_to_legacy on public.follows;
create trigger caspian_sync_follows_to_legacy
  after insert or update of status or delete on public.follows
  for each row execute function public.caspian_sync_follows();

drop policy if exists "Users can follow as themselves" on public.follows;
create policy "Users can follow as themselves"
  on public.follows for insert to authenticated
  with check (
    follower_id = auth.uid()
    and follower_id <> following_id
    and (
      (status = 'pending' and exists (
        select 1 from public.profiles p where p.id = following_id and p.is_private
      ))
      or (status = 'accepted' and exists (
        select 1 from public.profiles p
        where p.id = following_id
          and not p.is_private
          and not (p.blocked_users @> array[auth.uid()])
          and not exists (
            select 1 from public.blocked_users b
            where b.user_id = following_id and b.blocked_user_id = auth.uid()
          )
      ))
    )
    and not exists (
      select 1 from public.profiles p
      where p.id = auth.uid() and p.blocked_users @> array[following_id]
    )
    and not exists (
      select 1 from public.profiles p
      where p.id = following_id and p.blocked_users @> array[auth.uid()]
    )
  );
drop policy if exists "Users can remove their follows or followers" on public.follows;
create policy "Users can remove their follows or followers"
  on public.follows for delete to authenticated
  using (follower_id = auth.uid() or following_id = auth.uid());
drop policy if exists "Owners can approve follow requests" on public.follows;
create policy "Owners can approve follow requests"
  on public.follows for update to authenticated
  using (following_id = auth.uid() and status = 'pending')
  with check (following_id = auth.uid() and status = 'accepted');
grant update (status) on public.follows to authenticated;

drop policy if exists "Authenticated users can read follows" on public.follows;
create policy "Authenticated users can read follows"
  on public.follows for select to authenticated
  using (follower_id = auth.uid() or following_id = auth.uid());

drop policy if exists "Users can follow as themselves" on public.user_follows;
create policy "Users can follow as themselves"
  on public.user_follows for insert to authenticated
  with check (
    follower_id = auth.uid()
    and follower_id <> following_id
    and exists (
      select 1 from public.profiles p
      where p.id = following_id
        and not p.is_private
        and not (p.blocked_users @> array[auth.uid()])
    )
    and not exists (
      select 1 from public.profiles p
      where p.id = auth.uid() and p.blocked_users @> array[following_id]
    )
  );

drop policy if exists "Authenticated users can read posts" on public.posts;
create policy "Authenticated users can read posts"
  on public.posts for select to authenticated
  using (
    auth.uid() is not null
    and (
      user_id = auth.uid()
      or (
        not exists (
          select 1
          from public.profiles owner_profile, public.profiles viewer_profile
          where owner_profile.id = posts.user_id
            and viewer_profile.id = auth.uid()
            and (
              owner_profile.blocked_users @> array[auth.uid()]
              or viewer_profile.blocked_users @> array[posts.user_id]
              or exists (
                select 1 from public.blocked_users b
                where (b.user_id = auth.uid() and b.blocked_user_id = posts.user_id)
                   or (b.user_id = posts.user_id and b.blocked_user_id = auth.uid())
              )
            )
        )
        and exists (
          select 1 from public.profiles p
          where p.id = posts.user_id
            and (
              not p.is_private
              or exists (
                select 1 from public.follows f
                where f.follower_id = auth.uid()
                  and f.following_id = posts.user_id
                  and f.status = 'accepted'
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
      or (
        not exists (
          select 1
          from public.profiles owner_profile, public.profiles viewer_profile
          where owner_profile.id = reels.user_id
            and viewer_profile.id = auth.uid()
            and (
              owner_profile.blocked_users @> array[auth.uid()]
              or viewer_profile.blocked_users @> array[reels.user_id]
              or exists (
                select 1 from public.blocked_users b
                where (b.user_id = auth.uid() and b.blocked_user_id = reels.user_id)
                   or (b.user_id = reels.user_id and b.blocked_user_id = auth.uid())
              )
            )
        )
        and exists (
          select 1 from public.profiles p
          where p.id = reels.user_id
            and (
              (not p.is_private and (
                not reels.trial_reel
                or not exists (
                  select 1 from public.follows f
                  where f.follower_id = auth.uid()
                    and f.following_id = reels.user_id
                    and f.status = 'accepted'
                )
              ))
              or (
                p.is_private
                and exists (
                  select 1 from public.follows f
                  where f.follower_id = auth.uid()
                    and f.following_id = reels.user_id
                    and f.status = 'accepted'
                )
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
      and exists (
        select 1 from public.profiles p
        where p.id = stories.user_id
          and (
            not p.is_private
            or exists (
              select 1 from public.follows f
              where f.follower_id = auth.uid()
                and f.following_id = stories.user_id
                and f.status = 'accepted'
            )
          )
          and not (p.blocked_users @> array[auth.uid()])
          and not coalesce(p.privacy_settings -> 'hide_story_from' ? auth.uid()::text, false)
          and (
            not stories.is_close_friends
            or p.close_friends @> array[auth.uid()]
            or exists (
              select 1 from public.close_friends cf
              where cf.user_id = stories.user_id
                and cf.close_friend_id = auth.uid()
            )
          )
      )
      and not exists (
        select 1 from public.profiles viewer_profile
        where viewer_profile.id = auth.uid()
          and viewer_profile.blocked_users @> array[stories.user_id]
      )
      and not exists (
        select 1 from public.blocked_users b
        where (b.user_id = auth.uid() and b.blocked_user_id = stories.user_id)
           or (b.user_id = stories.user_id and b.blocked_user_id = auth.uid())
      )
    )
  );

drop policy if exists "Authenticated users can read post comments" on public.post_comments;
create policy "Authenticated users can read post comments"
  on public.post_comments for select to authenticated
  using (
    user_id = auth.uid()
    or (
      not is_hidden
      and exists (
        select 1 from public.posts p
        where p.id = post_comments.post_id
          and not coalesce(
            (select owner_profile.restricted_users @> array[post_comments.user_id]
             from public.profiles owner_profile
             where owner_profile.id = p.user_id),
            false
          )
      )
    )
  );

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
    and exists (
      select 1 from public.posts post
      where post.id = post_comments.post_id
        and (
          post.user_id = auth.uid()
          or coalesce(
            (select owner_profile.privacy_settings ->> 'who_can_comment'
             from public.profiles owner_profile
             where owner_profile.id = post.user_id),
            'everyone'
          ) = 'everyone'
          or (
            coalesce(
              (select owner_profile.privacy_settings ->> 'who_can_comment'
               from public.profiles owner_profile
               where owner_profile.id = post.user_id),
              'everyone'
            ) = 'people_you_follow'
            and exists (
              select 1 from public.follows f
              where f.follower_id = post.user_id
                and f.following_id = auth.uid()
                and f.status = 'accepted'
            )
          )
          or (
            coalesce(
              (select owner_profile.privacy_settings ->> 'who_can_comment'
               from public.profiles owner_profile
               where owner_profile.id = post.user_id),
              'everyone'
            ) = 'your_followers'
            and exists (
              select 1 from public.follows f
              where f.follower_id = auth.uid()
                and f.following_id = post.user_id
                and f.status = 'accepted'
            )
          )
        )
    )
  );

drop policy if exists "Users can create post tags" on public.post_tags;
create policy "Users can create post tags"
  on public.post_tags for insert to authenticated
  with check (
    created_by = auth.uid()
    and exists (
      select 1 from public.posts post
      join public.profiles owner_profile on owner_profile.id = post.user_id
      where post.id = post_tags.post_id
        and (
          owner_profile.id = auth.uid()
          or coalesce(owner_profile.privacy_settings ->> 'tagging', 'everyone') = 'everyone'
          or (
            coalesce(owner_profile.privacy_settings ->> 'tagging', 'everyone') = 'people_you_follow'
            and exists (
              select 1 from public.follows f
              where f.follower_id = owner_profile.id
                and f.following_id = post_tags.tagged_user_id
                and f.status = 'accepted'
            )
          )
        )
        and (
          not coalesce((owner_profile.privacy_settings ->> 'manual_tag_approval')::boolean, false)
          or status = 'pending'
        )
    )
  );

drop policy if exists "Authenticated users can read community chat" on public.community_messages;
create policy "Authenticated users can read community chat"
  on public.community_messages for select to authenticated
  using (
    auth.uid() is not null
    and not exists (
      select 1
      from public.profiles viewer_profile, public.profiles sender_profile
      where viewer_profile.id = auth.uid()
        and sender_profile.id = community_messages.user_id
        and (
          viewer_profile.blocked_users @> array[community_messages.user_id]
          or sender_profile.blocked_users @> array[auth.uid()]
          or exists (
            select 1 from public.blocked_users b
            where (b.user_id = auth.uid() and b.blocked_user_id = community_messages.user_id)
               or (b.user_id = community_messages.user_id and b.blocked_user_id = auth.uid())
          )
        )
    )
  );

create table if not exists public.user_activity_status (
  user_id uuid primary key references auth.users(id) on delete cascade,
  is_online boolean not null default false,
  updated_at timestamptz not null default now()
);

alter table public.user_activity_status enable row level security;
drop policy if exists "Users can read permitted activity status" on public.user_activity_status;
create policy "Users can read permitted activity status"
  on public.user_activity_status for select to authenticated
  using (
    user_id = auth.uid()
    or (
      is_online
      and exists (
        select 1 from public.profiles owner_profile
        where owner_profile.id = user_activity_status.user_id
          and coalesce(owner_profile.privacy_settings ->> 'show_activity_status', 'true') <> 'false'
          and not (owner_profile.blocked_users @> array[auth.uid()])
          and exists (
            select 1 from public.follows f
            where f.follower_id = auth.uid()
              and f.following_id = owner_profile.id
              and f.status = 'accepted'
          )
      )
      and exists (
        select 1 from public.profiles viewer_profile
        where viewer_profile.id = auth.uid()
          and coalesce(viewer_profile.privacy_settings ->> 'show_activity_status', 'true') <> 'false'
      )
      and not exists (
        select 1 from public.profiles viewer_profile
        where viewer_profile.id = auth.uid()
          and (
            viewer_profile.blocked_users @> array[user_activity_status.user_id]
            or viewer_profile.muted_users @> array[user_activity_status.user_id]
          )
      )
    )
  );
drop policy if exists "Users can publish own activity status" on public.user_activity_status;
create policy "Users can publish own activity status"
  on public.user_activity_status for insert to authenticated
  with check (
    user_id = auth.uid()
    and exists (
      select 1 from public.profiles p
      where p.id = auth.uid()
        and coalesce(p.privacy_settings ->> 'show_activity_status', 'true') <> 'false'
    )
  );
drop policy if exists "Users can update own activity status" on public.user_activity_status;
create policy "Users can update own activity status"
  on public.user_activity_status for update to authenticated
  using (
    user_id = auth.uid()
    and exists (
      select 1 from public.profiles p
      where p.id = auth.uid()
        and coalesce(p.privacy_settings ->> 'show_activity_status', 'true') <> 'false'
    )
  )
  with check (
    user_id = auth.uid()
    and exists (
      select 1 from public.profiles p
      where p.id = auth.uid()
        and coalesce(p.privacy_settings ->> 'show_activity_status', 'true') <> 'false'
    )
  );
drop policy if exists "Users can delete own activity status" on public.user_activity_status;
create policy "Users can delete own activity status"
  on public.user_activity_status for delete to authenticated
  using (user_id = auth.uid());
grant select, insert, update, delete on public.user_activity_status to authenticated;

do $$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime')
    and not exists (
      select 1 from pg_publication_tables
      where pubname = 'supabase_realtime'
        and schemaname = 'public'
        and tablename = 'direct_messages'
    ) then
    alter publication supabase_realtime add table public.direct_messages;
  end if;
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime')
    and not exists (
      select 1 from pg_publication_tables
      where pubname = 'supabase_realtime'
        and schemaname = 'public'
        and tablename = 'user_activity_status'
    ) then
    alter publication supabase_realtime add table public.user_activity_status;
  end if;
end
$$;
