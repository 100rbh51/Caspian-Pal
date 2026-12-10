create table if not exists public.reposts (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  post_id uuid references public.posts(id) on delete cascade,
  reel_id uuid references public.reels(id) on delete cascade,
  created_at timestamptz not null default now(),
  constraint reposts_exactly_one_target
    check ((post_id is null) <> (reel_id is null))
);

create unique index if not exists reposts_unique_post_by_user_idx
  on public.reposts (user_id, post_id)
  where post_id is not null;

create unique index if not exists reposts_unique_reel_by_user_idx
  on public.reposts (user_id, reel_id)
  where reel_id is not null;

alter table public.reposts enable row level security;

drop policy if exists "Authenticated users can view reposts" on public.reposts;
create policy "Authenticated users can view reposts"
  on public.reposts for select to authenticated
  using (true);

drop policy if exists "Users can create their own reposts" on public.reposts;
create policy "Users can create their own reposts"
  on public.reposts for insert to authenticated
  with check (
    user_id = auth.uid()
    and ((post_id is null) <> (reel_id is null))
  );

drop policy if exists "Users can delete their own reposts" on public.reposts;
create policy "Users can delete their own reposts"
  on public.reposts for delete to authenticated
  using (user_id = auth.uid());

grant select, insert, delete on public.reposts to authenticated;

do $$
begin
  if exists (
    select 1
    from pg_publication
    where pubname = 'supabase_realtime'
  ) and not exists (
    select 1
    from pg_publication_tables
    where pubname = 'supabase_realtime'
      and schemaname = 'public'
      and tablename = 'reposts'
  ) then
    execute 'alter publication supabase_realtime add table public.reposts';
  end if;
end
$$;
