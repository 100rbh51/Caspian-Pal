-- Creator payouts to a full bank account number
--
-- 1. A Vault key for payout details, created once (never regenerate it: saved account numbers
--    could no longer be read)
-- 2. creator_bank_accounts: the full account number, encrypted with that key. No member can read
--    or write it; only the functions below touch it
-- 3. creator_wallets.bank_account_holder, the name on the account; the wallet keeps the last
--    4 digits, the IFSC and the name so the app can show which account is saved
-- 4. set_creator_upi_id and set_creator_bank_account replace set_creator_payout_details: the
--    phone never gets the full number back, so each method is saved or removed on its own
-- 5. Payout details can't change while a withdrawal is in progress
-- 6. request_creator_payout needs the full number for a bank withdrawal
-- 7. admin_creator_payout_destination: the team reads where an open withdrawal goes
-- 8. get_creator_studio returns the account holder's name
--
-- pgcrypto lives in the extensions schema on the server, so functions that encrypt list it on
-- their search path.

-- ---------------------------------------------------------------------------
-- 1. The key
-- ---------------------------------------------------------------------------

do $$
begin
  if not exists (
    select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'vault' and p.proname = 'create_secret'
  ) then
    raise notice 'Vault is not available, so bank accounts cannot be saved until caspian_payout_key exists.';
  elsif not exists (select 1 from vault.decrypted_secrets where name = 'caspian_payout_key') then
    perform vault.create_secret(
      replace(gen_random_uuid()::text, '-', '') || replace(gen_random_uuid()::text, '-', ''),
      'caspian_payout_key',
      'Encrypts creator bank account numbers'
    );
  end if;
end;
$$;

-- Only the functions in this file call it.
create or replace function public.caspian_payout_key()
returns text
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $$
declare
  secret text;
begin
  select s.decrypted_secret into secret from vault.decrypted_secrets s where s.name = 'caspian_payout_key';
  if secret is null then
    raise exception 'Bank accounts can’t be saved right now. Please try again later.';
  end if;
  return secret;
end;
$$;

revoke all on function public.caspian_payout_key() from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- 2 and 3. Where a bank withdrawal goes
-- ---------------------------------------------------------------------------

create table if not exists public.creator_bank_accounts (
  user_id uuid primary key references auth.users(id) on delete cascade,
  account_number_encrypted bytea not null,
  updated_at timestamptz not null default now()
);

alter table public.creator_bank_accounts enable row level security;
revoke all on table public.creator_bank_accounts from public, anon, authenticated;

alter table public.creator_wallets add column if not exists bank_account_holder text;
alter table public.creator_wallets drop constraint if exists creator_wallets_bank_holder_valid;
alter table public.creator_wallets add constraint creator_wallets_bank_holder_valid
  check (bank_account_holder is null or char_length(bank_account_holder) between 2 and 100);

-- Bank details saved before this change had no full number behind them, so they can't be paid:
-- they are cleared and the creator adds the account again.
update public.creator_wallets w
set bank_account_last4 = null,
    bank_ifsc = null,
    bank_account_holder = null,
    updated_at = now()
where w.bank_account_last4 is not null
  and not exists (select 1 from public.creator_bank_accounts b where b.user_id = w.user_id);

-- The last 4 digits, the IFSC and the name are saved together or not at all.
alter table public.creator_wallets drop constraint if exists creator_wallets_bank_pair;
alter table public.creator_wallets add constraint creator_wallets_bank_pair check (
  (bank_account_last4 is null) = (bank_ifsc is null)
  and (bank_account_last4 is null) = (bank_account_holder is null)
);

-- ---------------------------------------------------------------------------
-- 4 and 5. Saving payout details
-- ---------------------------------------------------------------------------

drop function if exists public.set_creator_payout_details(text, text, text);

-- What every change to payout details needs: a signed-in, active account, a fresh "Verify it's
-- you" (so a borrowed phone can't send your Coins somewhere else) and no withdrawal in progress
-- (so the team pays the account the withdrawal was asked for).
create or replace function public.caspian_check_payout_change()
returns uuid
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $$
declare
  me uuid := auth.uid();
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
  if exists (select 1 from public.creator_payouts p where p.user_id = me and p.status = 'requested') then
    raise exception 'You can change where withdrawals go once your withdrawal in progress is settled.';
  end if;
  return me;
end;
$$;

revoke all on function public.caspian_check_payout_change() from public, anon, authenticated;

-- Saves a UPI ID; an empty value removes it. The bank account is left as it is.
create or replace function public.set_creator_upi_id(p_upi_id text default null)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  me uuid;
  upi text := nullif(lower(btrim(coalesce(p_upi_id, ''))), '');
begin
  me := public.caspian_check_payout_change();
  if upi is not null and upi !~ '^[a-z0-9._-]{2,200}@[a-z][a-z0-9]{1,63}$' then
    raise exception 'Enter a UPI ID like yourname@bank.';
  end if;

  insert into public.creator_wallets (user_id, upi_id, payout_details_updated_at)
  values (me, upi, now())
  on conflict (user_id) do update
    set upi_id = excluded.upi_id,
        payout_details_updated_at = now(),
        updated_at = now();
  return jsonb_build_object('upi_id', upi);
end;
$$;

revoke all on function public.set_creator_upi_id(text) from public, anon;
grant execute on function public.set_creator_upi_id(text) to authenticated;

-- Saves a bank account: the full number (9 to 18 digits; spaces and dashes are ignored), the
-- IFSC and the name on the account. All three empty removes it. The UPI ID is left as it is.
-- The number is stored encrypted; the wallet keeps only its last 4 digits.
create or replace function public.set_creator_bank_account(
  p_account_number text default null,
  p_ifsc text default null,
  p_account_holder text default null
)
returns jsonb
language plpgsql
security definer
set search_path = public, extensions, pg_temp
as $$
declare
  me uuid;
  account_number text := regexp_replace(coalesce(p_account_number, ''), '[[:space:]-]', '', 'g');
  ifsc text := nullif(upper(btrim(coalesce(p_ifsc, ''))), '');
  holder text := nullif(btrim(regexp_replace(coalesce(p_account_holder, ''), '[[:space:]]+', ' ', 'g')), '');
begin
  me := public.caspian_check_payout_change();

  if account_number = '' and ifsc is null and holder is null then
    delete from public.creator_bank_accounts b where b.user_id = me;
    update public.creator_wallets
    set bank_account_last4 = null,
        bank_ifsc = null,
        bank_account_holder = null,
        payout_details_updated_at = now(),
        updated_at = now()
    where user_id = me;
    return jsonb_build_object('bank_account_last4', null, 'bank_ifsc', null, 'bank_account_holder', null);
  end if;

  if account_number !~ '^[0-9]{9,18}$' then
    raise exception 'Enter the full account number: 9 to 18 digits.';
  end if;
  if ifsc is null or ifsc !~ '^[A-Z]{4}0[A-Z0-9]{6}$' then
    raise exception 'Enter the 11-character IFSC, like ABCD0123456.';
  end if;
  if holder is null or char_length(holder) not between 2 and 100 or holder !~ '^[A-Za-z][A-Za-z .''-]*$' then
    raise exception 'Enter the name on the bank account in English letters, as the bank has it.';
  end if;

  insert into public.creator_wallets (user_id, bank_account_last4, bank_ifsc, bank_account_holder, payout_details_updated_at)
  values (me, right(account_number, 4), ifsc, holder, now())
  on conflict (user_id) do update
    set bank_account_last4 = excluded.bank_account_last4,
        bank_ifsc = excluded.bank_ifsc,
        bank_account_holder = excluded.bank_account_holder,
        payout_details_updated_at = now(),
        updated_at = now();
  insert into public.creator_bank_accounts (user_id, account_number_encrypted, updated_at)
  values (me, pgp_sym_encrypt(account_number, public.caspian_payout_key(), 'cipher-algo=aes256'), now())
  on conflict (user_id) do update
    set account_number_encrypted = excluded.account_number_encrypted,
        updated_at = now();

  return jsonb_build_object('bank_account_last4', right(account_number, 4), 'bank_ifsc', ifsc, 'bank_account_holder', holder);
end;
$$;

revoke all on function public.set_creator_bank_account(text, text, text) from public, anon;
grant execute on function public.set_creator_bank_account(text, text, text) to authenticated;

-- ---------------------------------------------------------------------------
-- 6. Withdrawals (as in 20261231230000; a bank withdrawal now needs the full number)
-- ---------------------------------------------------------------------------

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
  elsif wallet.bank_account_last4 is not null
    and exists (select 1 from public.creator_bank_accounts b where b.user_id = me) then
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

-- ---------------------------------------------------------------------------
-- 7. For the team: where an open withdrawal goes
-- ---------------------------------------------------------------------------

create or replace function public.admin_creator_payout_destination(p_payout_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = public, extensions, pg_temp
as $$
declare
  payout public.creator_payouts%rowtype;
  wallet public.creator_wallets%rowtype;
  encrypted bytea;
begin
  if not public.caspian_is_admin() then
    raise exception 'Only the Caspian Pal team can see payout details.' using errcode = '42501';
  end if;
  select * into payout from public.creator_payouts p where p.id = p_payout_id;
  if not found then
    raise exception 'That withdrawal does not exist.';
  end if;
  if payout.status <> 'requested' then
    raise exception 'That withdrawal is already settled.';
  end if;
  if payout.method = 'upi' then
    return jsonb_build_object('payout_id', payout.id, 'amount', payout.amount_inr, 'method', 'upi', 'upi_id', payout.destination);
  end if;

  select * into wallet from public.creator_wallets w where w.user_id = payout.user_id;
  select b.account_number_encrypted into encrypted from public.creator_bank_accounts b where b.user_id = payout.user_id;
  if encrypted is null then
    raise exception 'This creator has no bank account saved. Mark the withdrawal failed so the Coins go back.';
  end if;
  return jsonb_build_object(
    'payout_id', payout.id,
    'amount', payout.amount_inr,
    'method', 'bank',
    'account_number', pgp_sym_decrypt(encrypted, public.caspian_payout_key()),
    'ifsc', wallet.bank_ifsc,
    'account_holder', wallet.bank_account_holder
  );
end;
$$;

revoke all on function public.admin_creator_payout_destination(uuid) from public, anon;
grant execute on function public.admin_creator_payout_destination(uuid) to authenticated;

-- ---------------------------------------------------------------------------
-- 8. The earnings screen (as in 20261231230000, plus the account holder's name)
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
    'bank_account_holder', wallet.bank_account_holder,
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
