-- Reel length rules, qualified views and Caspian Coins for creators.
--
-- 1. Reel length: every new Reel is 15 seconds to 3 minutes long. reels.duration_seconds is the
--    length in whole seconds. Reels posted before this keep the length they have.
-- 2. Qualified views: a view counts once someone other than the creator has watched a Reel for
--    10 seconds, once per account per Reel, for good. reel_views stays the watch history people
--    can clear; reel_qualified_views is kept apart so clearing history never counts a view twice.
--    reels.views_count now counts qualified views only.
-- 3. Caspian Coins: creator_wallets, creator_coin_ledger and creator_payouts. Coins come only from
--    verified net revenue, credited by the server (caspian_credit_reel_revenue, service role):
--    the creator gets 35% of a Reel's net revenue, 1 Coin = ₹1. Net revenue of ₹0 records a
--    0 Coin credit. Likes, comments and shares earn nothing.
-- 4. Withdrawals: request_creator_payout checks everything itself. Withdrawals unlock 180 days
--    after the creator's first Reel of 15 seconds to 3 minutes, need at least 500 Coins, a
--    verified government ID and a saved UPI ID or bank account.
-- 5. get_creator_studio: everything the earnings screen shows, for the signed-in creator only.
--
-- Safe to run twice.

-- ---------------------------------------------------------------------------
-- 1. Reel length
-- ---------------------------------------------------------------------------

alter table public.reels drop constraint if exists reels_duration_valid;
alter table public.reels add constraint reels_duration_valid
  check (duration_sec is null or (duration_sec > 0 and duration_sec <= 180));

alter table public.reels
  add column if not exists duration_seconds integer generated always as (round(duration_sec)::integer) stored;

-- New Reels, and any change to a Reel's length, must be 15 seconds to 3 minutes. Older Reels
-- that are shorter keep working; only their length can't be changed to one outside the rule.
create or replace function public.caspian_check_reel_length()
returns trigger
language plpgsql
set search_path = public, pg_temp
as $$
begin
  if tg_op = 'UPDATE' and new.duration_sec is not distinct from old.duration_sec then
    return new;
  end if;
  if new.duration_sec is null or new.duration_sec < 15 or new.duration_sec > 180 then
    raise exception 'Reels must be between 15 seconds and 3 minutes long.';
  end if;
  return new;
end;
$$;

drop trigger if exists caspian_check_reel_length on public.reels;
create trigger caspian_check_reel_length
  before insert or update of duration_sec on public.reels
  for each row execute function public.caspian_check_reel_length();

-- ---------------------------------------------------------------------------
-- 2. Wallets, payouts and the Coin ledger (the view counter below writes to wallets)
-- ---------------------------------------------------------------------------

create table if not exists public.creator_wallets (
  user_id uuid primary key references auth.users(id) on delete cascade,
  coins_balance numeric(12,2) not null default 0 check (coins_balance >= 0),
  lifetime_coins numeric(12,2) not null default 0 check (lifetime_coins >= 0),
  qualified_views_total bigint not null default 0 check (qualified_views_total >= 0),
  monetization_started_at timestamptz,
  upi_id text check (upi_id is null or upi_id ~ '^[a-z0-9._-]{2,200}@[a-z][a-z0-9]{1,63}$'),
  bank_account_last4 text check (bank_account_last4 is null or bank_account_last4 ~ '^[0-9]{4}$'),
  bank_ifsc text check (bank_ifsc is null or bank_ifsc ~ '^[A-Z]{4}0[A-Z0-9]{6}$'),
  payout_details_updated_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint creator_wallets_bank_pair check ((bank_account_last4 is null) = (bank_ifsc is null))
);

create table if not exists public.creator_payouts (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  amount_inr numeric(12,2) not null check (amount_inr >= 500),
  method text not null check (method in ('upi', 'bank')),
  destination text not null check (char_length(destination) between 3 and 300),
  status text not null default 'requested' check (status in ('requested', 'paid', 'failed')),
  reference text check (reference is null or char_length(reference) <= 120),
  requested_at timestamptz not null default now(),
  settled_at timestamptz,
  settled_by uuid references auth.users(id) on delete set null
);

-- One withdrawal in progress at a time.
create unique index if not exists creator_payouts_one_open
  on public.creator_payouts (user_id) where status = 'requested';
create index if not exists creator_payouts_user_idx
  on public.creator_payouts (user_id, requested_at desc);

-- Every change to a balance. A revenue credit is always 35% of the net revenue, rounded to the
-- paisa; the check makes any other share impossible to store.
create table if not exists public.creator_coin_ledger (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  reel_id uuid references public.reels(id) on delete set null,
  payout_id uuid references public.creator_payouts(id) on delete set null,
  event_type text not null check (event_type in ('reel_revenue', 'payout', 'payout_returned')),
  gross_inr numeric(12,2) not null default 0 check (gross_inr >= 0),
  net_revenue_inr numeric(12,2) not null default 0 check (net_revenue_inr >= 0),
  creator_coins numeric(12,2) not null,
  source_ref text check (source_ref is null or char_length(source_ref) between 1 and 200),
  note text check (note is null or char_length(note) <= 300),
  created_at timestamptz not null default now(),
  constraint creator_coin_ledger_share check (
    (event_type = 'reel_revenue' and gross_inr >= net_revenue_inr
      and creator_coins = round(net_revenue_inr * 0.35, 2))
    or (event_type = 'payout' and creator_coins < 0 and gross_inr = 0 and net_revenue_inr = 0)
    or (event_type = 'payout_returned' and creator_coins > 0 and gross_inr = 0 and net_revenue_inr = 0)
  )
);

-- A revenue report sent twice (same source_ref) is credited once.
create unique index if not exists creator_coin_ledger_source_ref_key
  on public.creator_coin_ledger (source_ref) where source_ref is not null;
create index if not exists creator_coin_ledger_user_idx
  on public.creator_coin_ledger (user_id, created_at desc);

-- Creators read their own rows; every change goes through the functions below.
alter table public.creator_wallets enable row level security;
alter table public.creator_payouts enable row level security;
alter table public.creator_coin_ledger enable row level security;
revoke all on public.creator_wallets from public, anon, authenticated;
revoke all on public.creator_payouts from public, anon, authenticated;
revoke all on public.creator_coin_ledger from public, anon, authenticated;
grant select on public.creator_wallets to authenticated;
grant select on public.creator_payouts to authenticated;
grant select on public.creator_coin_ledger to authenticated;

drop policy if exists "Creators read their wallet" on public.creator_wallets;
create policy "Creators read their wallet"
  on public.creator_wallets for select to authenticated
  using (user_id = auth.uid());

drop policy if exists "Creators read their withdrawals" on public.creator_payouts;
create policy "Creators read their withdrawals"
  on public.creator_payouts for select to authenticated
  using (user_id = auth.uid());

drop policy if exists "Creators read their Coin history" on public.creator_coin_ledger;
create policy "Creators read their Coin history"
  on public.creator_coin_ledger for select to authenticated
  using (user_id = auth.uid());

-- ---------------------------------------------------------------------------
-- 3. Qualified views
-- ---------------------------------------------------------------------------

create table if not exists public.reel_qualified_views (
  reel_id uuid not null references public.reels(id) on delete cascade,
  viewer_id uuid not null references auth.users(id) on delete cascade,
  creator_id uuid not null,
  watch_seconds numeric(6,1) not null check (watch_seconds >= 10 and watch_seconds <= 3600),
  qualified_at timestamptz not null default now(),
  constraint reel_qualified_views_pkey primary key (reel_id, viewer_id),
  constraint reel_qualified_views_not_creator check (viewer_id <> creator_id)
);

create index if not exists reel_qualified_views_viewer_idx
  on public.reel_qualified_views (viewer_id, qualified_at desc);
create index if not exists reel_qualified_views_creator_idx
  on public.reel_qualified_views (creator_id);

-- Nobody reads or writes these rows directly; counts show on reels and wallets.
alter table public.reel_qualified_views enable row level security;
revoke all on public.reel_qualified_views from public, anon, authenticated;

-- Counts one qualified view: someone other than the creator, 10 seconds or more, once per
-- account per Reel. Watching 10 seconds of two Reels takes at least 20 seconds, so an account
-- can't qualify a view less than 9 seconds after its last one. True when the view was counted.
create or replace function public.caspian_qualify_reel_view(p_reel_id uuid, p_viewer uuid, p_creator uuid, p_watch_seconds numeric)
returns boolean
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  watched numeric := round(least(greatest(coalesce(p_watch_seconds, 0), 0), 3600), 1);
  added integer := 0;
begin
  if p_reel_id is null or p_viewer is null or p_creator is null or p_viewer = p_creator or watched < 10 then
    return false;
  end if;
  perform pg_advisory_xact_lock(hashtextextended('caspian-qualified-view:' || p_viewer::text, 0));
  if exists (
    select 1 from public.reel_qualified_views q
    where q.reel_id = p_reel_id and q.viewer_id = p_viewer
  ) then
    return false;
  end if;
  if exists (
    select 1 from public.reel_qualified_views q
    where q.viewer_id = p_viewer and q.qualified_at > now() - interval '9 seconds'
  ) then
    return false;
  end if;
  insert into public.reel_qualified_views (reel_id, viewer_id, creator_id, watch_seconds)
  values (p_reel_id, p_viewer, p_creator, watched)
  on conflict (reel_id, viewer_id) do nothing;
  get diagnostics added = row_count;
  return added > 0;
end;
$$;

revoke all on function public.caspian_qualify_reel_view(uuid, uuid, uuid, numeric) from public, anon, authenticated;

-- Keeps reels.views_count and the creator's wallet total in step with qualified views.
create or replace function public.caspian_count_qualified_view()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  if tg_op = 'INSERT' then
    update public.reels set views_count = views_count + 1 where id = new.reel_id;
    insert into public.creator_wallets (user_id, qualified_views_total)
    values (new.creator_id, 1)
    on conflict (user_id) do update
      set qualified_views_total = public.creator_wallets.qualified_views_total + 1,
          updated_at = now();
    return new;
  end if;
  update public.reels set views_count = greatest(views_count - 1, 0) where id = old.reel_id;
  update public.creator_wallets
  set qualified_views_total = greatest(qualified_views_total - 1, 0),
      updated_at = now()
  where user_id = old.creator_id;
  return old;
end;
$$;

revoke all on function public.caspian_count_qualified_view() from public, anon, authenticated;

drop trigger if exists caspian_count_qualified_view on public.reel_qualified_views;
create trigger caspian_count_qualified_view
  after insert or delete on public.reel_qualified_views
  for each row execute function public.caspian_count_qualified_view();

-- Watch history no longer counts views by itself.
drop trigger if exists caspian_reel_view_count on public.reel_views;

-- The app calls this once someone has watched a Reel for 10 seconds. True when the view counted
-- now; false when it doesn't count (too short, your own Reel, already counted).
create or replace function public.record_reel_view(p_reel_id uuid, p_watch_seconds numeric)
returns boolean
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  me uuid := auth.uid();
  watched_reel record;
begin
  if me is null then
    raise exception 'Sign in to watch reels.' using errcode = '42501';
  end if;
  if coalesce(p_watch_seconds, 0) < 10 then
    return false;
  end if;
  select r.id, r.user_id, r.visibility, r.trial_reel into watched_reel
  from public.reels r
  where r.id = p_reel_id;
  if watched_reel.id is null
     or not public.caspian_can_view_reel(watched_reel.user_id, watched_reel.visibility, watched_reel.trial_reel) then
    raise exception 'That Reel is not available.' using errcode = '42501';
  end if;
  if watched_reel.user_id = me or not public.caspian_account_active(me) then
    return false;
  end if;
  return public.caspian_qualify_reel_view(p_reel_id, me, watched_reel.user_id, p_watch_seconds);
end;
$$;

revoke all on function public.record_reel_view(uuid, numeric) from public, anon;
grant execute on function public.record_reel_view(uuid, numeric) to authenticated;

-- One watch of a reel, as before: keeps your history (latest time, longest watch, finished or
-- not) and adds the play, its watch time and a first completion to the reel. A watch can't add
-- more time than has passed since your last one. A watch of 10 seconds or more also counts the
-- qualified view, so app versions that only report here still count views the same way.
create or replace function public.caspian_record_reel_view(p_reel_id uuid, p_watch_sec numeric default 0, p_completed boolean default false)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  me uuid := auth.uid();
  watched_reel record;
  last_seen timestamptz;
  was_completed boolean;
  watched numeric;
  finished boolean := coalesce(p_completed, false);
begin
  if me is null then
    raise exception 'Sign in to watch reels.' using errcode = '42501';
  end if;
  select r.id, r.user_id, r.visibility, r.trial_reel into watched_reel
  from public.reels r
  where r.id = p_reel_id;
  if watched_reel.id is null
     or not public.caspian_can_view_reel(watched_reel.user_id, watched_reel.visibility, watched_reel.trial_reel) then
    raise exception 'That Reel is not available.' using errcode = '42501';
  end if;

  watched := round(least(greatest(coalesce(p_watch_sec, 0), 0), 3600), 1);
  select v.viewed_at, v.completed into last_seen, was_completed
  from public.reel_views v
  where v.reel_id = p_reel_id and v.user_id = me
  for update;

  if last_seen is not null then
    watched := round(least(watched, greatest(extract(epoch from (now() - last_seen)), 0)), 1);
    update public.reel_views
    set watch_duration_sec = greatest(watch_duration_sec, watched),
        completed = completed or finished,
        viewed_at = now()
    where reel_id = p_reel_id and user_id = me;
  else
    was_completed := false;
    insert into public.reel_views (reel_id, user_id, watch_duration_sec, completed, viewed_at)
    values (p_reel_id, me, watched, finished, now());
  end if;

  if watched_reel.user_id <> me then
    update public.reels
    set plays_count = plays_count + 1,
        watch_seconds_total = watch_seconds_total + watched,
        completions_count = completions_count + case when finished and not was_completed then 1 else 0 end
    where id = p_reel_id;
    if watched >= 10 and public.caspian_account_active(me) then
      perform public.caspian_qualify_reel_view(p_reel_id, me, watched_reel.user_id, watched);
    end if;
  end if;
end;
$$;

revoke all on function public.caspian_record_reel_view(uuid, numeric, boolean) from public, anon;
grant execute on function public.caspian_record_reel_view(uuid, numeric, boolean) to authenticated;

-- ---------------------------------------------------------------------------
-- 4. When a creator's 180 days start
-- ---------------------------------------------------------------------------

-- The first Reel of 15 seconds to 3 minutes starts the creator's 180 days.
create or replace function public.caspian_start_creator_wallet()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  if new.duration_sec between 15 and 180 then
    insert into public.creator_wallets (user_id, monetization_started_at)
    values (new.user_id, now())
    on conflict (user_id) do update
      set monetization_started_at = now(),
          updated_at = now()
      where public.creator_wallets.monetization_started_at is null;
  end if;
  return new;
end;
$$;

revoke all on function public.caspian_start_creator_wallet() from public, anon, authenticated;

drop trigger if exists caspian_start_creator_wallet on public.reels;
create trigger caspian_start_creator_wallet
  after insert on public.reels
  for each row execute function public.caspian_start_creator_wallet();

-- ---------------------------------------------------------------------------
-- 5. Bringing what is already there in line
-- ---------------------------------------------------------------------------

-- Watch history already kept: someone other than the creator watched for 10 seconds or more.
insert into public.reel_qualified_views (reel_id, viewer_id, creator_id, watch_seconds, qualified_at)
select v.reel_id, v.user_id, r.user_id, least(v.watch_duration_sec, 3600), v.viewed_at
from public.reel_views v
join public.reels r on r.id = v.reel_id
where v.watch_duration_sec >= 10 and v.user_id <> r.user_id
on conflict (reel_id, viewer_id) do nothing;

-- views_count becomes the qualified count everywhere.
update public.reels r
set views_count = counted.n
from (
  select r2.id, count(q.reel_id) as n
  from public.reels r2
  left join public.reel_qualified_views q on q.reel_id = r2.id
  group by r2.id
) counted
where counted.id = r.id and r.views_count is distinct from counted.n;

-- A wallet for every creator with a qualifying Reel or a qualified view. Creators who already
-- have a Reel of 15 seconds to 3 minutes start their 180 days now, when Coins begin.
insert into public.creator_wallets (user_id)
select distinct r.user_id
from public.reels r
where r.duration_sec between 15 and 180
   or exists (select 1 from public.reel_qualified_views q where q.reel_id = r.id)
on conflict (user_id) do nothing;

update public.creator_wallets w
set qualified_views_total = counted.n,
    updated_at = now()
from (
  select w2.user_id, count(q.reel_id) as n
  from public.creator_wallets w2
  left join public.reel_qualified_views q on q.creator_id = w2.user_id
  group by w2.user_id
) counted
where counted.user_id = w.user_id and w.qualified_views_total is distinct from counted.n;

update public.creator_wallets w
set monetization_started_at = now(),
    updated_at = now()
where w.monetization_started_at is null
  and exists (select 1 from public.reels r where r.user_id = w.user_id and r.duration_sec between 15 and 180);

-- ---------------------------------------------------------------------------
-- 6. Crediting verified net revenue (server only)
-- ---------------------------------------------------------------------------

-- Called by a trusted server job with a Reel's verified revenue for a period. The creator gets
-- 35% of the net revenue as Coins (1 Coin = ₹1). Net revenue of ₹0 records a 0 Coin credit.
-- A source_ref already credited is skipped, so a report sent twice pays once.
create or replace function public.caspian_credit_reel_revenue(
  p_reel_id uuid,
  p_gross_inr numeric,
  p_net_revenue_inr numeric,
  p_source_ref text default null,
  p_note text default null
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  creator uuid;
  length_sec numeric;
  gross numeric := round(coalesce(p_gross_inr, 0), 2);
  net numeric := round(coalesce(p_net_revenue_inr, 0), 2);
  coins numeric;
  ref text := nullif(btrim(coalesce(p_source_ref, '')), '');
  entry uuid;
begin
  if gross < 0 or net < 0 or net > gross then
    raise exception 'Net revenue must be zero or more and no higher than gross revenue.' using errcode = '22023';
  end if;
  select r.user_id, r.duration_sec into creator, length_sec
  from public.reels r
  where r.id = p_reel_id;
  if creator is null then
    raise exception 'That Reel does not exist.' using errcode = '22023';
  end if;
  if length_sec is null or length_sec < 15 or length_sec > 180 then
    raise exception 'Only Reels of 15 seconds to 3 minutes earn Coins.' using errcode = '22023';
  end if;
  if ref is not null and exists (select 1 from public.creator_coin_ledger l where l.source_ref = ref) then
    return jsonb_build_object('credited', false, 'duplicate', true, 'creator_coins', 0);
  end if;

  coins := round(net * 0.35, 2);
  insert into public.creator_wallets (user_id, coins_balance, lifetime_coins, monetization_started_at)
  values (creator, coins, coins, now())
  on conflict (user_id) do update
    set coins_balance = public.creator_wallets.coins_balance + excluded.coins_balance,
        lifetime_coins = public.creator_wallets.lifetime_coins + excluded.lifetime_coins,
        monetization_started_at = coalesce(public.creator_wallets.monetization_started_at, excluded.monetization_started_at),
        updated_at = now();
  insert into public.creator_coin_ledger (user_id, reel_id, event_type, gross_inr, net_revenue_inr, creator_coins, source_ref, note)
  values (creator, p_reel_id, 'reel_revenue', gross, net, coins, ref, nullif(left(btrim(coalesce(p_note, '')), 300), ''))
  returning id into entry;
  return jsonb_build_object('credited', true, 'ledger_id', entry, 'creator_coins', coins);
end;
$$;

revoke all on function public.caspian_credit_reel_revenue(uuid, numeric, numeric, text, text) from public, anon, authenticated;
grant execute on function public.caspian_credit_reel_revenue(uuid, numeric, numeric, text, text) to service_role;

-- ---------------------------------------------------------------------------
-- 7. Payout details and withdrawals
-- ---------------------------------------------------------------------------

-- Saves where withdrawals go: a UPI ID, or the last 4 digits and IFSC of a bank account (or
-- both). Empty values clear them. Needs a fresh "Verify it's you", so a borrowed phone can't
-- send your Coins somewhere else.
create or replace function public.set_creator_payout_details(
  p_upi_id text default null,
  p_bank_account_last4 text default null,
  p_bank_ifsc text default null
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  me uuid := auth.uid();
  upi text := nullif(lower(btrim(coalesce(p_upi_id, ''))), '');
  last4 text := nullif(btrim(coalesce(p_bank_account_last4, '')), '');
  ifsc text := nullif(upper(btrim(coalesce(p_bank_ifsc, ''))), '');
begin
  if me is null then
    raise exception 'Sign in to add payout details.' using errcode = '42501';
  end if;
  if not public.caspian_account_active(me) then
    raise exception 'Your account is not active.' using errcode = '42501';
  end if;
  if not public.caspian_recent_auth() then
    raise exception 'Verify it’s you again to continue.' using errcode = '28000';
  end if;
  if upi is not null and upi !~ '^[a-z0-9._-]{2,200}@[a-z][a-z0-9]{1,63}$' then
    raise exception 'Enter a UPI ID like yourname@bank.';
  end if;
  if (last4 is null) <> (ifsc is null) then
    raise exception 'Enter both the last 4 digits of the account number and its IFSC.';
  end if;
  if last4 is not null and last4 !~ '^[0-9]{4}$' then
    raise exception 'Enter the last 4 digits of your account number.';
  end if;
  if ifsc is not null and ifsc !~ '^[A-Z]{4}0[A-Z0-9]{6}$' then
    raise exception 'Enter the 11-character IFSC, like ABCD0123456.';
  end if;

  insert into public.creator_wallets (user_id, upi_id, bank_account_last4, bank_ifsc, payout_details_updated_at)
  values (me, upi, last4, ifsc, now())
  on conflict (user_id) do update
    set upi_id = excluded.upi_id,
        bank_account_last4 = excluded.bank_account_last4,
        bank_ifsc = excluded.bank_ifsc,
        payout_details_updated_at = now(),
        updated_at = now();
  return jsonb_build_object('upi_id', upi, 'bank_account_last4', last4, 'bank_ifsc', ifsc);
end;
$$;

revoke all on function public.set_creator_payout_details(text, text, text) from public, anon;
grant execute on function public.set_creator_payout_details(text, text, text) to authenticated;

-- Asks for a withdrawal. Checks, in this order: 180 days since the creator's first Reel of
-- 15 seconds to 3 minutes, a balance of at least 500 Coins, a verified government ID and saved
-- payout details. The amount (the whole balance when empty) leaves the balance at once and goes
-- to the UPI ID when one is saved, otherwise the bank account.
create or replace function public.request_creator_payout(p_amount numeric default null)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  me uuid := auth.uid();
  wallet public.creator_wallets%rowtype;
  unlock_at timestamptz;
  verified boolean;
  amount numeric;
  payout_method text;
  payout_to text;
  payout uuid;
begin
  if me is null then
    raise exception 'Sign in to withdraw.' using errcode = '42501';
  end if;
  if not public.caspian_account_active(me) then
    raise exception 'Your account is not active.' using errcode = '42501';
  end if;

  select * into wallet from public.creator_wallets w where w.user_id = me for update;
  if not found or wallet.monetization_started_at is null then
    raise exception 'Withdrawals unlock 180 days after your first Reel of 15 seconds to 3 minutes.';
  end if;
  unlock_at := wallet.monetization_started_at + interval '180 days';
  if now() < unlock_at then
    raise exception 'Withdrawals unlock on %.', to_char(unlock_at at time zone 'Asia/Kolkata', 'FMDD FMMonth YYYY');
  end if;
  if wallet.coins_balance < 500 then
    raise exception 'You need at least 500 Coins to withdraw.';
  end if;
  select coalesce(p.is_verified, false) into verified from public.profiles p where p.id = me;
  if not coalesce(verified, false) then
    raise exception 'Verify your government ID to withdraw.';
  end if;
  if wallet.upi_id is not null then
    payout_method := 'upi';
    payout_to := wallet.upi_id;
  elsif wallet.bank_account_last4 is not null and wallet.bank_ifsc is not null then
    payout_method := 'bank';
    payout_to := 'Account ending ' || wallet.bank_account_last4 || ', IFSC ' || wallet.bank_ifsc;
  else
    raise exception 'Add a UPI ID or bank account to withdraw.';
  end if;

  amount := round(coalesce(p_amount, wallet.coins_balance), 2);
  if amount < 500 or amount > wallet.coins_balance then
    raise exception 'Choose an amount from 500 Coins up to your balance.';
  end if;
  if exists (select 1 from public.creator_payouts p where p.user_id = me and p.status = 'requested') then
    raise exception 'You already have a withdrawal in progress.';
  end if;

  insert into public.creator_payouts (user_id, amount_inr, method, destination)
  values (me, amount, payout_method, payout_to)
  returning id into payout;
  insert into public.creator_coin_ledger (user_id, payout_id, event_type, creator_coins, note)
  values (me, payout, 'payout', -amount, case when payout_method = 'upi' then 'Withdrawal to UPI' else 'Withdrawal to bank account' end);
  update public.creator_wallets
  set coins_balance = coins_balance - amount,
      updated_at = now()
  where user_id = me;

  return jsonb_build_object(
    'payout_id', payout,
    'amount', amount,
    'method', payout_method,
    'status', 'requested',
    'coins_balance', wallet.coins_balance - amount
  );
end;
$$;

revoke all on function public.request_creator_payout(numeric) from public, anon;
grant execute on function public.request_creator_payout(numeric) to authenticated;

-- The team marks a withdrawal paid (with its transfer reference) or failed. A failed one goes
-- back into the creator's balance.
create or replace function public.admin_settle_creator_payout(p_payout_id uuid, p_paid boolean, p_reference text default null)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  me uuid := auth.uid();
  payout public.creator_payouts%rowtype;
begin
  if not public.caspian_is_admin() then
    raise exception 'Only the Caspian Pal team can settle withdrawals.' using errcode = '42501';
  end if;
  select * into payout from public.creator_payouts p where p.id = p_payout_id for update;
  if not found then
    raise exception 'That withdrawal does not exist.';
  end if;
  if payout.status <> 'requested' then
    raise exception 'That withdrawal is already settled.';
  end if;

  update public.creator_payouts
  set status = case when coalesce(p_paid, false) then 'paid' else 'failed' end,
      settled_at = now(),
      settled_by = me,
      reference = nullif(left(btrim(coalesce(p_reference, '')), 120), '')
  where id = payout.id;

  if not coalesce(p_paid, false) then
    update public.creator_wallets
    set coins_balance = coins_balance + payout.amount_inr,
        updated_at = now()
    where user_id = payout.user_id;
    insert into public.creator_coin_ledger (user_id, payout_id, event_type, creator_coins, note)
    values (payout.user_id, payout.id, 'payout_returned', payout.amount_inr, 'Withdrawal returned to your balance');
  end if;
  return jsonb_build_object('payout_id', payout.id, 'status', case when coalesce(p_paid, false) then 'paid' else 'failed' end);
end;
$$;

revoke all on function public.admin_settle_creator_payout(uuid, boolean, text) from public, anon;
grant execute on function public.admin_settle_creator_payout(uuid, boolean, text) to authenticated;

-- ---------------------------------------------------------------------------
-- 8. The earnings screen
-- ---------------------------------------------------------------------------

create or replace function public.get_creator_studio()
returns jsonb
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $$
declare
  me uuid := auth.uid();
  wallet public.creator_wallets%rowtype;
  unlock_at timestamptz;
begin
  if me is null then
    raise exception 'Sign in to see your earnings.' using errcode = '42501';
  end if;
  select * into wallet from public.creator_wallets w where w.user_id = me;
  unlock_at := wallet.monetization_started_at + interval '180 days';

  return jsonb_build_object(
    'coins_balance', coalesce(wallet.coins_balance, 0),
    'lifetime_coins', coalesce(wallet.lifetime_coins, 0),
    'qualified_views_total', coalesce(wallet.qualified_views_total, 0),
    'monetization_started_at', wallet.monetization_started_at,
    'unlock_at', unlock_at,
    'unlocked', coalesce(now() >= unlock_at, false),
    'eligible_reels', (select count(*) from public.reels r where r.user_id = me and r.duration_sec between 15 and 180),
    'total_reels', (select count(*) from public.reels r where r.user_id = me),
    'is_verified', coalesce((select p.is_verified from public.profiles p where p.id = me), false),
    'upi_id', wallet.upi_id,
    'bank_account_last4', wallet.bank_account_last4,
    'bank_ifsc', wallet.bank_ifsc,
    'open_payout', (
      select to_jsonb(x) from (
        select p.id, p.amount_inr, p.method, p.destination, p.status, p.requested_at
        from public.creator_payouts p
        where p.user_id = me and p.status = 'requested'
        limit 1
      ) x
    ),
    'ledger', coalesce((
      select jsonb_agg(to_jsonb(x) order by x.created_at desc) from (
        select l.id, l.event_type, l.reel_id, l.gross_inr, l.net_revenue_inr, l.creator_coins, l.note, l.created_at
        from public.creator_coin_ledger l
        where l.user_id = me
        order by l.created_at desc
        limit 30
      ) x
    ), '[]'::jsonb),
    'payouts', coalesce((
      select jsonb_agg(to_jsonb(x) order by x.requested_at desc) from (
        select p.id, p.amount_inr, p.method, p.destination, p.status, p.reference, p.requested_at, p.settled_at
        from public.creator_payouts p
        where p.user_id = me
        order by p.requested_at desc
        limit 10
      ) x
    ), '[]'::jsonb),
    'rules', jsonb_build_object(
      'min_seconds', 15, 'max_seconds', 180, 'view_seconds', 10,
      'creator_share', 0.35, 'lock_days', 180, 'min_payout', 500
    ),
    'server_now', now()
  );
end;
$$;

revoke all on function public.get_creator_studio() from public, anon;
grant execute on function public.get_creator_studio() to authenticated;
