-- People can remove their own notifications: the × on a row and "Clear all" in the panel.
--
-- Until now the table allowed reading and marking read only, so a delete from the app either
-- failed (no privilege) or removed nothing, and removed rows came back on the next load.
-- Safe to run more than once.

drop policy if exists "Users can delete their own notifications" on public.notifications;
create policy "Users can delete their own notifications"
  on public.notifications for delete to authenticated
  using (recipient_id = auth.uid());

grant delete on public.notifications to authenticated;

notify pgrst, 'reload schema';
