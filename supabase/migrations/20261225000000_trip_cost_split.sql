-- Caspian Pal: cost-split tags on trips ("Cab split", "Stay split", "Trek split", "Food split").
--
-- Adds (additive, safe to re-run):
--   * trips.cost_split - what the host wants to share with companions: any of
--     'cab', 'stay', 'trek', 'food'. Set when posting a trip; shown on Explore trip cards.
--
-- The app works before this is applied (it retries trip queries without the column and hides
-- the tags), so it can be run at any time.
--
-- Requires 20261220000000_trips_and_tracker.sql.

alter table public.trips
  add column if not exists cost_split text[] not null default '{}';

do $$
begin
  if not exists (
    select 1 from pg_constraint
    where conrelid = 'public.trips'::regclass and conname = 'trips_cost_split_valid'
  ) then
    alter table public.trips
      add constraint trips_cost_split_valid
        check (cost_split <@ array['cab', 'stay', 'trek', 'food']::text[] and cardinality(cost_split) <= 4);
  end if;
end;
$$;

-- Hosts set it like the other trip details (column-level grants, as in the trips migration).
grant insert (cost_split) on public.trips to authenticated;
grant update (cost_split) on public.trips to authenticated;

notify pgrst, 'reload schema';
