-- Replies in travel community chats: swipe a message to the right (or tap Reply on a desktop) to answer
-- it, and the answer shows a quote of it, as in direct messages and group chats.
--
--   * public.travel_community_messages.reply_to_id: the message this one answers. When that message is
--     deleted (by its sender, or as a disappearing message), the answer stays and loses the quote.
--   * A reply must point at a message in the same community. One that doesn't (another community, or a
--     message deleted in the meantime) is posted as an ordinary message instead of being refused.
--
-- Run after 20261230000000_travel_communities.sql and 20261231020000_community_info_and_rich_messages.sql.
-- Until it runs, the app loads community chats without quotes and says replies need a database update.
-- Safe to run more than once.

alter table public.travel_community_messages
  add column if not exists reply_to_id uuid references public.travel_community_messages(id) on delete set null;

-- Deleting a message finds its replies through this index.
create index if not exists travel_community_messages_reply_idx
  on public.travel_community_messages (reply_to_id)
  where reply_to_id is not null;

-- Keeps a reply inside its own community. Security definer so the check sees the message itself,
-- not only what the poster may read.
create or replace function public.caspian_community_message_reply()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  if new.reply_to_id is not null and not exists (
    select 1
      from public.travel_community_messages parent
     where parent.id = new.reply_to_id
       and parent.community_id = new.community_id
  ) then
    new.reply_to_id := null;
  end if;
  return new;
end;
$$;

drop trigger if exists travel_community_messages_reply on public.travel_community_messages;
create trigger travel_community_messages_reply
  before insert on public.travel_community_messages
  for each row execute function public.caspian_community_message_reply();

revoke all on function public.caspian_community_message_reply() from public, anon, authenticated;

-- Members may set the message they answer when they post (never change it later).
grant insert (reply_to_id) on public.travel_community_messages to authenticated;
