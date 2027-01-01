-- Birth dates and account-closing reasons are readable only by their owner and admins.
-- profiles is readable by every signed-in person, so these values are moved out of it as they
-- are written. The old columns stay (always empty) so installed apps keep working.
-- Applied to the live project on 2027-01-01.
create table public.profile_private (
  user_id uuid primary key references auth.users (id) on delete cascade,
  birth_date date,
  deactivation_reason text,
  deletion_reason text,
  updated_at timestamptz not null default now()
);
alter table public.profile_private enable row level security;
revoke all on public.profile_private from anon, authenticated;
grant select on public.profile_private to authenticated;
create policy "Owner and admins read private profile fields" on public.profile_private
  for select to authenticated using (user_id = auth.uid() or public.caspian_is_admin());

create function public.caspian_keep_profile_private() returns trigger
language plpgsql security definer set search_path = '' as $f$
begin
  if new.account_status = 'active' then
    update public.profile_private set deactivation_reason = null, deletion_reason = null, updated_at = now()
     where user_id = new.id and (deactivation_reason is not null or deletion_reason is not null);
    new.deactivation_reason := null;
    new.deletion_reason := null;
  end if;
  if new.birth_date is not null or new.deactivation_reason is not null or new.deletion_reason is not null then
    insert into public.profile_private as p (user_id, birth_date, deactivation_reason, deletion_reason)
    values (new.id, new.birth_date, new.deactivation_reason, new.deletion_reason)
    on conflict (user_id) do update set
      birth_date = coalesce(excluded.birth_date, p.birth_date),
      deactivation_reason = coalesce(excluded.deactivation_reason, p.deactivation_reason),
      deletion_reason = coalesce(excluded.deletion_reason, p.deletion_reason),
      updated_at = now();
    new.birth_date := null;
    new.deactivation_reason := null;
    new.deletion_reason := null;
  end if;
  return new;
end $f$;
revoke all on function public.caspian_keep_profile_private() from public, anon, authenticated;

-- Named to run after the other profile guards, which check the values first.
create trigger zz_caspian_keep_profile_private before insert or update on public.profiles
  for each row execute function public.caspian_keep_profile_private();

update public.profiles set birth_date = birth_date
 where birth_date is not null or deactivation_reason is not null or deletion_reason is not null;
