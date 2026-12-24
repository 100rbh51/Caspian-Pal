-- Plain usernames in phone pushes for Caspian Pal.
--
-- The app shows every username without a leading @ (kabir, not @kabir). Phone pushes for activity
-- (likes, comments, replies, mentions, tags, follows, new Reels) still read "@kabir liked your post"
-- because caspian_push_activity_targets put an @ in front of the name. This recreates that function
-- exactly as 20261231110000_home_pro_upgrade.sql left it, with only that @ removed, so a push reads
-- "kabir liked your post". Titles, trip pushes (which carry no name), filters, rules and the tap data
-- are unchanged. @mentions inside a caption or comment are part of the notice text and stay as typed.
--
-- Safe to run more than once.

create or replace function public.caspian_push_activity_targets(p_ids uuid[])
returns table (token text, user_id uuid, tag text, title text, body text, channel text, data jsonb)
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select t.token, t.user_id, 'notification:' || n.id,
         case
           when n.type in ('like', 'reel_like', 'story_like', 'comment_like') then 'New like'
           when n.type in ('comment', 'reel_comment') then 'New comment'
           when n.type in ('post_reply', 'reel_reply') then 'New reply'
           when n.type in ('post_mention', 'reel_mention') then 'New mention'
           when n.type = 'post_tag' then 'New tag'
           when n.type = 'follow' then 'New follower'
           when n.type = 'reel_new' then 'New Reel'
           when n.type = 'trip_request' then 'Trip join request'
           when n.type = 'trip_request_accepted' then 'Trip request accepted'
           when n.type = 'trip_request_declined' then 'Trip request declined'
           else 'Caspian'
         end,
         left(
           case when n.type like 'trip\_%' then n."text" else n.actor_username || ' ' || n."text" end,
           240
         ),
         'activity',
         jsonb_build_object(
           'kind', 'notification',
           'id', n.id::text,
           'type', n.type,
           'post_id', coalesce(n.post_id::text, ''),
           'post_comment_id', coalesce(n.post_comment_id::text, ''),
           'story_id', coalesce(n.story_id::text, ''),
           'trip_id', coalesce(n.trip_id::text, ''),
           'reel_id', coalesce(n.reel_id::text, ''),
           'reel_comment_id', coalesce(n.reel_comment_id::text, ''),
           'actor_id', n.actor_id::text
         )
  from public.notifications n
  join public.profiles p on p.id = n.recipient_id
  join public.user_push_tokens t on t.user_id = n.recipient_id
  where n.id = any(coalesce(p_ids, '{}'))
    and not n.is_read
    and n.created_at >= now() - interval '10 minutes'
    and public.caspian_reel_notice_allowed(n.recipient_id, n.actor_id, public.caspian_notice_pref(n.type))
    and (
      n.type in ('reel_new', 'trip_request', 'trip_request_accepted', 'trip_request_declined')
      or (
        (
          coalesce(p.privacy_settings -> 'notifications' ->> 'only_verified', 'false') <> 'true'
          or exists (select 1 from public.profiles a where a.id = n.actor_id and coalesce(a.is_verified, false))
        )
        and (
          coalesce(p.privacy_settings -> 'notifications' ->> 'only_following', 'false') <> 'true'
          or exists (
            select 1 from public.follows f
            where f.follower_id = n.recipient_id and f.following_id = n.actor_id and f.status = 'accepted'
          )
        )
      )
    )
  order by n.created_at, t.token
  limit 2000;
$$;

revoke all on function public.caspian_push_activity_targets(uuid[]) from public, anon, authenticated;
grant execute on function public.caspian_push_activity_targets(uuid[]) to service_role;
