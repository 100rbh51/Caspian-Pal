-- Monetization switches, Caspian Pal's own sponsored cards, and destination partner picks.
--
-- Everything starts switched off or empty: no sponsored cards, no trip service fee, and no partner
-- picks until the team adds them. Members can read what is switched on; only admins
-- (profiles.is_admin) can change anything. Safe to run more than once.
--
-- Sponsored cards only ever show in two discovery places in the app: between Reels in the Reels
-- tab and between trip cards in Explore. The server returns none while ads_enabled is false.

-- ---------------------------------------------------------------------------------------------
-- 1. One row of switches
-- ---------------------------------------------------------------------------------------------
create table if not exists public.app_monetization_settings (
  id boolean primary key default true check (id),
  ads_enabled boolean not null default false,
  reels_ad_every integer not null default 7 check (reels_ad_every between 3 and 50),
  explore_ad_every integer not null default 6 check (explore_ad_every between 3 and 50),
  trip_fee_enabled boolean not null default false,
  trip_fee_percent numeric(4, 2) not null default 5 check (trip_fee_percent >= 0 and trip_fee_percent <= 20),
  partners_enabled boolean not null default true,
  updated_at timestamptz not null default now()
);

insert into public.app_monetization_settings (id) values (true) on conflict (id) do nothing;

create or replace function public.caspian_touch_monetization_settings()
returns trigger
language plpgsql
set search_path = public, pg_temp
as $$
begin
  new.updated_at := now();
  return new;
end;
$$;

drop trigger if exists caspian_touch_monetization_settings on public.app_monetization_settings;
create trigger caspian_touch_monetization_settings
  before update on public.app_monetization_settings
  for each row execute function public.caspian_touch_monetization_settings();

alter table public.app_monetization_settings enable row level security;

drop policy if exists "Members read the monetization switches" on public.app_monetization_settings;
create policy "Members read the monetization switches" on public.app_monetization_settings
  for select to authenticated using (true);

drop policy if exists "Admins change the monetization switches" on public.app_monetization_settings;
create policy "Admins change the monetization switches" on public.app_monetization_settings
  for update to authenticated
  using (public.caspian_is_admin())
  with check (public.caspian_is_admin());

revoke all on table public.app_monetization_settings from anon, authenticated;
grant select on table public.app_monetization_settings to authenticated;
grant update (ads_enabled, reels_ad_every, explore_ad_every, trip_fee_enabled, trip_fee_percent, partners_enabled)
  on table public.app_monetization_settings to authenticated;

-- ---------------------------------------------------------------------------------------------
-- 2. Sponsored cards, sold and added by the Caspian Pal team
-- ---------------------------------------------------------------------------------------------
create table if not exists public.sponsored_cards (
  id uuid primary key default gen_random_uuid(),
  placement text not null default 'any' check (placement in ('any', 'reels', 'explore')),
  sponsor_name text not null check (char_length(btrim(sponsor_name)) between 2 and 60),
  title text not null check (char_length(btrim(title)) between 2 and 80),
  body text not null default '' check (char_length(body) <= 200),
  image_url text not null check (image_url ~ '^https://[^[:space:]]+$' and char_length(image_url) <= 1000),
  cta_label text not null default 'Learn more' check (char_length(btrim(cta_label)) between 2 and 24),
  target_url text not null check (target_url ~ '^https://[^[:space:]]+$' and char_length(target_url) <= 1000),
  starts_at timestamptz not null default now(),
  ends_at timestamptz,
  is_active boolean not null default true,
  sort_order integer not null default 0,
  created_at timestamptz not null default now(),
  constraint sponsored_cards_window check (ends_at is null or ends_at > starts_at)
);

create index if not exists sponsored_cards_live_idx on public.sponsored_cards (placement, sort_order) where is_active;

alter table public.sponsored_cards enable row level security;

drop policy if exists "Members see live sponsored cards while ads are on" on public.sponsored_cards;
create policy "Members see live sponsored cards while ads are on" on public.sponsored_cards
  for select to authenticated
  using (
    is_active
    and starts_at <= now()
    and (ends_at is null or ends_at > now())
    and exists (select 1 from public.app_monetization_settings s where s.ads_enabled)
  );

drop policy if exists "Admins manage sponsored cards" on public.sponsored_cards;
create policy "Admins manage sponsored cards" on public.sponsored_cards
  for all to authenticated
  using (public.caspian_is_admin())
  with check (public.caspian_is_admin());

revoke all on table public.sponsored_cards from anon, authenticated;
grant select, insert, update, delete on table public.sponsored_cards to authenticated;

-- ---------------------------------------------------------------------------------------------
-- 3. Destination partners: stays, rentals and insurance the team has picked for a place
-- ---------------------------------------------------------------------------------------------
-- place_key is the app's lowercase place key (for example 'manali', 'goa', 'ladakh') or the
-- place name before its first comma in lowercase; 'any' shows for every trip.
create table if not exists public.destination_partners (
  id uuid primary key default gen_random_uuid(),
  place_key text not null check (place_key ~ '^[a-z][a-z0-9 -]{1,40}$'),
  category text not null check (category in ('stay', 'rental', 'insurance')),
  name text not null check (char_length(btrim(name)) between 2 and 60),
  blurb text not null default '' check (char_length(blurb) <= 140),
  url text not null check (url ~ '^https://[^[:space:]]+$' and char_length(url) <= 1000),
  sort_order integer not null default 0,
  is_active boolean not null default true,
  created_at timestamptz not null default now()
);

create index if not exists destination_partners_place_idx on public.destination_partners (place_key, category, sort_order) where is_active;

alter table public.destination_partners enable row level security;

drop policy if exists "Members see active partners while partners are on" on public.destination_partners;
create policy "Members see active partners while partners are on" on public.destination_partners
  for select to authenticated
  using (
    is_active
    and exists (select 1 from public.app_monetization_settings s where s.partners_enabled)
  );

drop policy if exists "Admins manage destination partners" on public.destination_partners;
create policy "Admins manage destination partners" on public.destination_partners
  for all to authenticated
  using (public.caspian_is_admin())
  with check (public.caspian_is_admin());

revoke all on table public.destination_partners from anon, authenticated;
grant select, insert, update, delete on table public.destination_partners to authenticated;
