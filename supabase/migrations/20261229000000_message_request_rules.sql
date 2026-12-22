-- Message request rules: "Verified travellers only" and "Trip companions only".
-- Safe to run more than once. Run it after 20261224000000_dm_one_shot_fix.sql.
--
-- Settings and privacy -> Privacy and safety -> Trip requests and DMs -> "Who can message you"
-- (profiles.privacy_settings ->> 'who_can_message'):
--   everyone           anyone can start a chat (the default)
--   verified           only senders whose own profile is verified
--   companions         only people on the same trip as you (trip_members)
--   people_you_follow  anyone; chats from people you don't follow arrive as requests (app side)
--   no_one             nobody new
-- Blocks always win. A reply is always allowed once the other person has written to you.
--
-- Only public.caspian_dm_can_send changes. The direct_messages insert policy and
-- get_or_create_dm_thread already call it, so they follow the new rules without changes.

create or replace function public.caspian_dm_can_send(p_recipient uuid)
returns boolean
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select auth.uid() is not null
    and p_recipient is not null
    and p_recipient <> auth.uid()
    and not public.caspian_blocked_with_me(p_recipient)
    and (
      exists (
        select 1 from public.direct_messages dm
        where dm.sender_id = p_recipient and dm.recipient_id = auth.uid()
      )
      or case coalesce(
        (select p.privacy_settings ->> 'who_can_message' from public.profiles p where p.id = p_recipient),
        'everyone'
      )
        when 'no_one' then false
        when 'verified' then coalesce(
          (select p.is_verified from public.profiles p where p.id = auth.uid()),
          false
        )
        when 'companions' then exists (
          select 1
          from public.trip_members mine
          join public.trip_members theirs on theirs.trip_id = mine.trip_id
          where mine.user_id = auth.uid() and theirs.user_id = p_recipient
        ) or exists (
          select 1
          from public.trips t
          join public.trip_members m on m.trip_id = t.id
          where (t.creator_id = auth.uid() and m.user_id = p_recipient)
             or (t.creator_id = p_recipient and m.user_id = auth.uid())
        )
        else true
      end
    );
$$;

revoke all on function public.caspian_dm_can_send(uuid) from public, anon;
grant execute on function public.caspian_dm_can_send(uuid) to authenticated;

notify pgrst, 'reload schema';
