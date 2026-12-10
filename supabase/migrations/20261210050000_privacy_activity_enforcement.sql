drop policy if exists "Participants can read direct messages" on public.direct_messages;
create policy "Participants can read direct messages"
  on public.direct_messages for select to authenticated
  using (
    (auth.uid() = sender_id or auth.uid() = recipient_id)
    and not (
      recipient_id = auth.uid()
      and is_request
      and exists (
        select 1
        from public.profiles recipient_profile,
          unnest(coalesce(recipient_profile.hidden_words, '{}'::text[])) as hidden_word(value)
        where recipient_profile.id = auth.uid()
          and length(trim(hidden_word.value)) > 0
          and position(lower(trim(hidden_word.value)) in lower(body)) > 0
      )
    )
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
            select 1 from public.blocked_users blocked
            where (blocked.user_id = auth.uid() and blocked.blocked_user_id = other_profile.id)
               or (blocked.user_id = other_profile.id and blocked.blocked_user_id = auth.uid())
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
            select 1 from public.blocked_users blocked
            where (blocked.user_id = auth.uid() and blocked.blocked_user_id = recipient_id)
               or (blocked.user_id = recipient_id and blocked.blocked_user_id = auth.uid())
          )
        )
        and (
          coalesce(recipient_profile.privacy_settings ->> 'who_can_message', 'everyone') = 'everyone'
          or (
            recipient_profile.privacy_settings ->> 'who_can_message' = 'people_you_follow'
            and exists (
              select 1 from public.follows f
              where f.follower_id = recipient_id
                and f.following_id = auth.uid()
                and f.status = 'accepted'
            )
          )
        )
        and (
          coalesce(recipient_profile.privacy_settings ->> 'limit_interactions', 'false') <> 'true'
          or (
            recipient_profile.privacy_settings ->> 'limit_interactions_until' is not null
            and recipient_profile.privacy_settings ->> 'limit_interactions_until'
              <= to_char(now() at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')
          )
          or exists (
            select 1 from public.follows f
            where f.follower_id = auth.uid()
              and f.following_id = recipient_id
              and f.status = 'accepted'
              and f.created_at <= now() - make_interval(days => greatest(1, least(30,
                case
                  when coalesce(recipient_profile.privacy_settings ->> 'limit_interactions_days', '') ~ '^[0-9]+$'
                    then (recipient_profile.privacy_settings ->> 'limit_interactions_days')::integer
                  else 7
                end
              )))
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
      join public.profiles owner_profile on owner_profile.id = post.user_id
      where post.id = post_comments.post_id
        and (
          post.user_id = auth.uid()
          or coalesce(owner_profile.privacy_settings ->> 'who_can_comment', 'everyone') = 'everyone'
          or (
            owner_profile.privacy_settings ->> 'who_can_comment' = 'people_you_follow'
            and exists (
              select 1 from public.follows f
              where f.follower_id = post.user_id and f.following_id = auth.uid() and f.status = 'accepted'
            )
          )
          or (
            owner_profile.privacy_settings ->> 'who_can_comment' = 'your_followers'
            and exists (
              select 1 from public.follows f
              where f.follower_id = auth.uid() and f.following_id = post.user_id and f.status = 'accepted'
            )
          )
        )
        and (
          coalesce(owner_profile.privacy_settings ->> 'limit_interactions', 'false') <> 'true'
          or (
            owner_profile.privacy_settings ->> 'limit_interactions_until' is not null
            and owner_profile.privacy_settings ->> 'limit_interactions_until'
              <= to_char(now() at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')
          )
          or exists (
            select 1 from public.follows f
            where f.follower_id = auth.uid()
              and f.following_id = post.user_id
              and f.status = 'accepted'
              and f.created_at <= now() - make_interval(days => greatest(1, least(30,
                case
                  when coalesce(owner_profile.privacy_settings ->> 'limit_interactions_days', '') ~ '^[0-9]+$'
                    then (owner_profile.privacy_settings ->> 'limit_interactions_days')::integer
                  else 7
                end
              )))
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
      select 1 from public.reels reel
      join public.profiles owner_profile on owner_profile.id = reel.user_id
      where reel.id = reel_comments.reel_id
        and (
          reel.user_id = auth.uid()
          or coalesce(owner_profile.privacy_settings ->> 'who_can_comment', 'everyone') = 'everyone'
          or (
            owner_profile.privacy_settings ->> 'who_can_comment' = 'people_you_follow'
            and exists (
              select 1 from public.follows f
              where f.follower_id = reel.user_id and f.following_id = auth.uid() and f.status = 'accepted'
            )
          )
          or (
            owner_profile.privacy_settings ->> 'who_can_comment' = 'your_followers'
            and exists (
              select 1 from public.follows f
              where f.follower_id = auth.uid() and f.following_id = reel.user_id and f.status = 'accepted'
            )
          )
        )
        and (
          coalesce(owner_profile.privacy_settings ->> 'limit_interactions', 'false') <> 'true'
          or (
            owner_profile.privacy_settings ->> 'limit_interactions_until' is not null
            and owner_profile.privacy_settings ->> 'limit_interactions_until'
              <= to_char(now() at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')
          )
          or exists (
            select 1 from public.follows f
            where f.follower_id = auth.uid()
              and f.following_id = reel.user_id
              and f.status = 'accepted'
              and f.created_at <= now() - make_interval(days => greatest(1, least(30,
                case
                  when coalesce(owner_profile.privacy_settings ->> 'limit_interactions_days', '') ~ '^[0-9]+$'
                    then (owner_profile.privacy_settings ->> 'limit_interactions_days')::integer
                  else 7
                end
              )))
          )
        )
    )
  );

create or replace function public.caspian_guard_call_log_insert()
returns trigger
language plpgsql
security invoker
set search_path = public, pg_temp
as $$
declare
  sender_profile public.profiles%rowtype;
  receiver_profile public.profiles%rowtype;
  call_privacy text;
  limit_days integer := 7;
begin
  if new.caller_id <> auth.uid() then
    raise exception 'Only the caller can create a call log.';
  end if;
  select * into sender_profile from public.profiles where id = new.caller_id;
  select * into receiver_profile from public.profiles where id = new.recipient_id;
  if sender_profile.id is null or receiver_profile.id is null then
    raise exception 'Call participant profile not found.';
  end if;
  if sender_profile.blocked_users @> array[new.recipient_id]
    or receiver_profile.blocked_users @> array[new.caller_id]
    or exists (
      select 1 from public.blocked_users blocked
      where (blocked.user_id = new.caller_id and blocked.blocked_user_id = new.recipient_id)
         or (blocked.user_id = new.recipient_id and blocked.blocked_user_id = new.caller_id)
    ) then
    raise exception 'Calls are unavailable for blocked accounts.';
  end if;
  call_privacy := coalesce(receiver_profile.privacy_settings ->> 'who_can_call',
    receiver_profile.privacy_settings ->> 'call_privacy', 'everyone');
  if call_privacy in ('no_one', 'nobody') then
    raise exception 'This account does not accept calls.';
  end if;
  if call_privacy in ('people_you_follow', 'following')
    and not exists (
      select 1 from public.follows
      where follower_id = new.recipient_id
        and following_id = new.caller_id
        and status = 'accepted'
    ) then
    raise exception 'This account does not accept calls from you.';
  end if;
  if coalesce(receiver_profile.privacy_settings ->> 'limit_interactions', 'false') = 'true'
    and (
      receiver_profile.privacy_settings ->> 'limit_interactions_until' is null
      or receiver_profile.privacy_settings ->> 'limit_interactions_until'
        > to_char(now() at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')
    ) then
    if coalesce(receiver_profile.privacy_settings ->> 'limit_interactions_days', '') ~ '^[0-9]+$' then
      limit_days := greatest(1, least(30, (receiver_profile.privacy_settings ->> 'limit_interactions_days')::integer));
    end if;
    if not exists (
      select 1 from public.follows f
      where f.follower_id = new.caller_id
        and f.following_id = new.recipient_id
        and f.status = 'accepted'
        and f.created_at <= now() - make_interval(days => limit_days)
    ) then
      raise exception 'This account is limiting calls from non-followers and recent followers.';
    end if;
  end if;
  return new;
end;
$$;

create or replace function public.caspian_notify_post_activity()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  post_owner_id uuid;
  actor_username text;
  actor_avatar text;
  activity_type text;
  activity_text text;
  recipient_settings jsonb;
  actor_settings jsonb;
  preference_key text;
begin
  select p.user_id into post_owner_id
  from public.posts p where p.id = new.post_id;
  if post_owner_id is null or post_owner_id = new.user_id then
    return new;
  end if;
  select p.privacy_settings into actor_settings
  from public.profiles p where p.id = new.user_id;
  if coalesce(actor_settings ->> 'activity_feed', 'true') = 'false' then
    return new;
  end if;
  if tg_table_name = 'post_comments' and coalesce(to_jsonb(new) ->> 'is_hidden', 'false') = 'true' then
    return new;
  end if;
  select p.privacy_settings into recipient_settings
  from public.profiles p where p.id = post_owner_id;
  if coalesce(recipient_settings -> 'notifications' ->> 'paused', 'false') = 'true' then
    return new;
  end if;
  select nullif(trim(p.username), ''), p.avatar_url
    into actor_username, actor_avatar
    from public.profiles p where p.id = new.user_id;
  actor_username := coalesce(actor_username, 'member_' || left(replace(new.user_id::text, '-', ''), 12));
  if tg_table_name = 'post_likes' then
    activity_type := 'like';
    preference_key := 'likes';
    activity_text := 'liked your post';
  else
    activity_type := 'comment';
    preference_key := 'comments';
    activity_text := 'commented: ' || left(coalesce(to_jsonb(new) ->> 'body', ''), 260);
  end if;
  if coalesce(recipient_settings -> 'notifications' ->> preference_key, 'true') = 'false' then
    return new;
  end if;
  insert into public.notifications (
    recipient_id, actor_id, actor_username, actor_avatar, type, post_id, "text"
  ) values (
    post_owner_id, new.user_id, actor_username, actor_avatar, activity_type, new.post_id, activity_text
  );
  return new;
end;
$$;

revoke all on function public.caspian_notify_post_activity() from public, anon, authenticated;

create or replace function public.caspian_record_screen_time(p_day text, p_increment integer)
returns jsonb
language plpgsql
security invoker
set search_path = public, pg_temp
as $$
declare
  updated_settings jsonb;
begin
  if auth.uid() is null
    or p_day !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$'
    or p_increment < 1
    or p_increment > 120 then
    raise exception 'Invalid screen-time update.';
  end if;
  update public.profiles as profile
  set privacy_settings = coalesce(profile.privacy_settings, '{}'::jsonb)
    || jsonb_build_object(
      'screen_time_by_day',
        (
          select coalesce(jsonb_object_agg(entry.key, entry.value), '{}'::jsonb)
          from jsonb_each(
            coalesce(profile.privacy_settings -> 'screen_time_by_day', '{}'::jsonb)
            || jsonb_build_object(
              p_day,
              (
                case
                  when coalesce(profile.privacy_settings -> 'screen_time_by_day' ->> p_day, '') ~ '^[0-9]+$'
                    then (profile.privacy_settings -> 'screen_time_by_day' ->> p_day)::integer
                  else 0
                end
              ) + p_increment
            )
          ) as entry(key, value)
          where entry.key >= to_char(p_day::date - 13, 'YYYY-MM-DD')
        )
    )
  where profile.id = auth.uid()
  returning profile.privacy_settings -> 'screen_time_by_day'
    into updated_settings;
  if not found then
    raise exception 'Profile not found.';
  end if;
  return updated_settings;
end;
$$;

revoke all on function public.caspian_record_screen_time(text, integer) from public, anon;
grant execute on function public.caspian_record_screen_time(text, integer) to authenticated;
