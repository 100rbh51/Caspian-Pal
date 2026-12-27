-- Tells every admin, in the app and by push, when a government ID is sent for review.
-- The push goes out through the existing trigger on notifications (caspian_push_on_insert); any
-- type starting verification_ already gets the title "ID verification".

alter table public.notifications drop constraint if exists notifications_type_check;
alter table public.notifications add constraint notifications_type_check check (type = any (array[
  'like', 'comment', 'follow', 'story_like', 'trip_request', 'trip_request_accepted', 'trip_request_declined',
  'reel_like', 'reel_comment', 'reel_reply', 'reel_mention', 'reel_new', 'post_reply', 'post_mention',
  'post_tag', 'comment_like', 'verification_approved', 'verification_rejected', 'verification_revoked',
  'verification_submitted'
]));

alter table public.notifications drop constraint if exists notifications_target_present;
alter table public.notifications add constraint notifications_target_present check (
  (type = any (array['like', 'comment', 'post_mention', 'post_tag']) and post_id is not null)
  or (type = any (array['post_reply', 'comment_like']) and post_id is not null and post_comment_id is not null)
  or (type = 'follow' and actor_id is not null)
  or (type = 'story_like' and story_id is not null)
  or (type = any (array['trip_request', 'trip_request_accepted', 'trip_request_declined']) and trip_id is not null)
  or (type = any (array['reel_like', 'reel_new', 'reel_mention']) and reel_id is not null)
  or (type = any (array['reel_comment', 'reel_reply']) and reel_id is not null and reel_comment_id is not null)
  or (type = any (array['verification_approved', 'verification_rejected', 'verification_revoked', 'verification_submitted']))
);

-- One notice per admin for each new request. Nothing about the ID itself is copied into it.
-- A failure here never stops the member's submission.
create or replace function public.caspian_notify_admins_of_id_request()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  begin
    insert into public.notifications (recipient_id, actor_id, actor_username, actor_avatar, type, "text")
    select admin.id, member.id, member.username, member.avatar_url, 'verification_submitted',
           member.username || ' sent a government ID for review.'
    from public.profiles member
    join public.profiles admin on admin.is_admin and admin.id <> member.id
    where member.id = new.user_id
      and coalesce(admin.account_status, 'active') = 'active';
  exception when others then
    raise warning 'Admins were not told about ID request %: %', new.id, sqlerrm;
  end;
  return new;
end;
$$;

revoke all on function public.caspian_notify_admins_of_id_request() from public, anon, authenticated;

drop trigger if exists caspian_notify_admins_on_id_request on public.verification_requests;
create trigger caspian_notify_admins_on_id_request
  after insert on public.verification_requests
  for each row
  when (new.status = 'pending' and new.id_type is not null)
  execute function public.caspian_notify_admins_of_id_request();

notify pgrst, 'reload schema';
