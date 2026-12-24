-- Explore and Trips pro for Caspian Pal.
--
-- 1. Trip chat welcome without @: "👋 Welcome kabir to CP-TRIP-001 · Manali".
-- 2. Government ID verification with admin review.
--    * A private storage bucket, verification-docs. Members upload only into their own {uid}/
--      folder and cannot read the files back. Only admins can read them (and so create the
--      short-lived signed links the review screen uses).
--    * verification_requests gains the ID type, the name and date of birth on the ID, the last
--      4 characters, a hash of the ID number, the three photo paths, consent time, a rejection
--      reason and the reviewer. The full ID number never reaches the server: the app sends a
--      SHA-256 of it, and the server mixes in a secret kept in Vault (HMAC), so the stored hash
--      cannot be reversed or guessed without that secret. One ID can only ever back one account:
--      a unique index covers pending and approved requests, and a revoked ID cannot be reused by
--      another account either.
--    * profiles.is_admin (members can never change it) and caspian_is_admin(). The owner account
--      (saurabh_pal12) is made an admin here.
--    * submit_govt_id_verification, admin_list_verifications, admin_review_verification
--      (approve, reject with a reason, revoke with a reason). Every step goes to
--      verification_audit_log, and the member gets a notification (and a push).
--    * The old note-only request path is closed: requests now need an ID. A member's own note-only
--      request that is still waiting is closed when they send their ID.
-- 3. Verification is required to host a trip or to ask to join one (checked in the database, not
--    only in the app). Existing trips are left as they are. Hosts can also ask for "Extra trusted"
--    travellers: members who have completed at least one Caspian Pal trip (trips.trusted_only).
-- 4. Multi-stop routes: trip_stops (order, place, country, coordinates, dates, how you travel to
--    the stop). Anyone who can see the trip can read its stops. The host changes them only while
--    the trip is in Planning, through caspian_set_trip_stops.
-- 5. Money: cost estimates per category on trips (est_cab, est_stay, est_trek, est_food, for the
--    whole group), and a real expense splitter: trip_expenses and trip_expense_shares, readable
--    only by the trip's members. add_trip_expense splits equally (to the paisa) or by custom
--    amounts that must add up; settle_trip_share settles what one member owes another (both
--    ways); delete_trip_expense removes one. No new expenses or deletions once the trip is
--    completed; settling up still works after that.
--
-- Safe to run more than once.

-- ---------------------------------------------------------------------------------------------
-- 1. Trip chat welcome without @
-- ---------------------------------------------------------------------------------------------
create or replace function public.caspian_after_trip_member_insert()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  trip_row public.trips%rowtype;
  chat_id uuid;
  member_username text;
begin
  if new.role <> 'member' then
    return new;
  end if;

  update public.trips
  set companions_count = companions_count + 1
  where id = new.trip_id
  returning * into trip_row;

  chat_id := public.caspian_ensure_trip_group_chat(new.trip_id);
  if chat_id is not null then
    insert into public.group_members (group_id, user_id, role)
    values (chat_id, new.user_id, 'member')
    on conflict (group_id, user_id) do nothing;

    select username into member_username from public.profiles where id = new.user_id;
    insert into public.group_messages (group_id, sender_id, body, message_type)
    values (
      chat_id,
      trip_row.creator_id,
      '👋 Welcome ' || coalesce(nullif(member_username, ''), 'companion') || ' to ' || trip_row.trip_code
        || ' · ' || trip_row.destination,
      'text'
    );
  end if;
  return new;
end;
$$;

-- ---------------------------------------------------------------------------------------------
-- 2a. Admins
-- ---------------------------------------------------------------------------------------------
alter table public.profiles add column if not exists is_admin boolean not null default false;

-- Members can never make themselves verified or an admin, and gender is locked once set.
create or replace function public.caspian_guard_profile_safety_fields()
returns trigger
language plpgsql
security invoker
set search_path = public, pg_temp
as $$
begin
  if current_user not in ('authenticated', 'anon') then
    return new;
  end if;
  if tg_op = 'INSERT' then
    new.is_verified := false;
    new.is_admin := false;
    return new;
  end if;
  if new.is_verified is distinct from old.is_verified then
    raise exception 'Verification status is managed by Caspian Pal and cannot be changed from the app.'
      using errcode = '42501';
  end if;
  if new.is_admin is distinct from old.is_admin then
    raise exception 'Admin access is managed by Caspian Pal and cannot be changed from the app.'
      using errcode = '42501';
  end if;
  if old.gender is not null and new.gender is distinct from old.gender then
    raise exception 'Gender is locked after onboarding to keep Boys Only and Girls Only trips safe. Contact support to correct it.'
      using errcode = '42501';
  end if;
  return new;
end;
$$;

-- Whether the signed-in member is an admin.
create or replace function public.caspian_is_admin()
returns boolean
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select coalesce((select p.is_admin from public.profiles p where p.id = auth.uid()), false);
$$;

-- The owner account reviews IDs from inside the app.
update public.profiles set is_admin = true where username = 'saurabh_pal12' and not is_admin;

-- ---------------------------------------------------------------------------------------------
-- 2b. Private bucket for ID photos
-- ---------------------------------------------------------------------------------------------
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('verification-docs', 'verification-docs', false, 10485760,
        array['image/jpeg', 'image/png', 'image/webp', 'image/heic', 'image/heif'])
on conflict (id) do update
set public = false,
    file_size_limit = excluded.file_size_limit,
    allowed_mime_types = excluded.allowed_mime_types;

drop policy if exists "Members upload their own ID photos" on storage.objects;
create policy "Members upload their own ID photos"
  on storage.objects for insert to authenticated
  with check (bucket_id = 'verification-docs' and (storage.foldername(name))[1] = auth.uid()::text);

drop policy if exists "Admins read ID photos" on storage.objects;
create policy "Admins read ID photos"
  on storage.objects for select to authenticated
  using (bucket_id = 'verification-docs' and public.caspian_is_admin());

drop policy if exists "Admins delete ID photos" on storage.objects;
create policy "Admins delete ID photos"
  on storage.objects for delete to authenticated
  using (bucket_id = 'verification-docs' and public.caspian_is_admin());

-- ---------------------------------------------------------------------------------------------
-- 2c. Verification requests with a government ID
-- ---------------------------------------------------------------------------------------------
alter table public.verification_requests
  add column if not exists id_type text,
  add column if not exists full_name_on_id text,
  add column if not exists dob_on_id date,
  add column if not exists id_last4 text,
  add column if not exists id_hash text,
  add column if not exists front_path text,
  add column if not exists back_path text,
  add column if not exists selfie_path text,
  add column if not exists consent_accepted_at timestamptz,
  add column if not exists rejection_reason text,
  add column if not exists reviewed_by uuid references public.profiles(id) on delete set null;

alter table public.verification_requests drop constraint if exists verification_requests_status_valid;
alter table public.verification_requests add constraint verification_requests_status_valid
  check (status in ('pending', 'approved', 'rejected', 'revoked'));
alter table public.verification_requests drop constraint if exists verification_requests_id_type_valid;
alter table public.verification_requests add constraint verification_requests_id_type_valid
  check (id_type is null or id_type in ('aadhaar', 'pan', 'passport', 'driving_licence', 'voter_id'));
alter table public.verification_requests drop constraint if exists verification_requests_id_last4_valid;
alter table public.verification_requests add constraint verification_requests_id_last4_valid
  check (id_last4 is null or id_last4 ~ '^[A-Z0-9]{4}$');
alter table public.verification_requests drop constraint if exists verification_requests_id_hash_valid;
alter table public.verification_requests add constraint verification_requests_id_hash_valid
  check (id_hash is null or id_hash ~ '^[0-9a-f]{64}$');
alter table public.verification_requests drop constraint if exists verification_requests_name_on_id_length;
alter table public.verification_requests add constraint verification_requests_name_on_id_length
  check (full_name_on_id is null or char_length(full_name_on_id) between 2 and 100);
alter table public.verification_requests drop constraint if exists verification_requests_reason_length;
alter table public.verification_requests add constraint verification_requests_reason_length
  check (rejection_reason is null or char_length(rejection_reason) <= 300);

-- The same government ID can back only one pending or approved request.
create unique index if not exists verification_requests_id_hash_active_idx
  on public.verification_requests (id_hash)
  where id_hash is not null and status in ('pending', 'approved');

-- Every submission and decision, for the admins (no member access; written by the functions).
create table if not exists public.verification_audit_log (
  id uuid primary key default gen_random_uuid(),
  request_id uuid references public.verification_requests(id) on delete set null,
  user_id uuid not null references public.profiles(id) on delete cascade,
  actor_id uuid references public.profiles(id) on delete set null,
  action text not null,
  reason text not null default '',
  created_at timestamptz not null default now(),
  constraint verification_audit_action_valid check (action in ('submitted', 'approved', 'rejected', 'revoked')),
  constraint verification_audit_reason_length check (char_length(reason) <= 300)
);
create index if not exists verification_audit_log_user_idx on public.verification_audit_log (user_id, created_at desc);
alter table public.verification_audit_log enable row level security;
revoke all on public.verification_audit_log from anon, authenticated;

-- New requests always start pending and unreviewed.
create or replace function public.caspian_prepare_verification_request()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  new.note := btrim(coalesce(new.note, ''));
  new.status := 'pending';
  new.created_at := now();
  new.reviewed_at := null;
  new.reviewed_by := null;
  new.rejection_reason := null;
  if exists (select 1 from public.profiles p where p.id = new.user_id and p.is_verified) then
    raise exception 'Your profile is already verified.' using errcode = '22023';
  end if;
  if exists (select 1 from public.verification_requests v where v.user_id = new.user_id and v.status = 'pending') then
    raise exception 'Your verification request is already being reviewed.' using errcode = '23505';
  end if;
  return new;
end;
$$;

-- Approving verifies the member; revoking their approved request takes the badge away again.
create or replace function public.caspian_apply_verification_decision()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  if new.status is distinct from old.status then
    if new.reviewed_at is not distinct from old.reviewed_at then
      new.reviewed_at := now();
    end if;
    if new.status = 'approved' then
      update public.profiles set is_verified = true where id = new.user_id;
    elsif new.status = 'revoked' and old.status = 'approved' then
      update public.profiles set is_verified = false
      where id = new.user_id
        and not exists (
          select 1 from public.verification_requests v
          where v.user_id = new.user_id and v.status = 'approved' and v.id <> new.id
        );
    end if;
  end if;
  return new;
end;
$$;

-- The note-only request is gone: members ask through submit_govt_id_verification.
drop policy if exists "Members request verification" on public.verification_requests;
revoke insert, update, delete on public.verification_requests from anon, authenticated;

-- The secret mixed into ID hashes. Created once; never printed or exported.
-- (gen_random_uuid draws from the server's strong random source: two of them give 244 random bits.)
do $$
begin
  if not exists (
    select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'vault' and p.proname = 'create_secret'
  ) then
    raise notice 'Vault is not available, so ID checks stay off until caspian_id_hash_pepper exists.';
  elsif not exists (select 1 from vault.decrypted_secrets where name = 'caspian_id_hash_pepper') then
    perform vault.create_secret(
      replace(gen_random_uuid()::text, '-', '') || replace(gen_random_uuid()::text, '-', ''),
      'caspian_id_hash_pepper',
      'Mixed into government ID hashes so they cannot be guessed'
    );
  end if;
end;
$$;

-- Notices about verification decisions (no post, Reel or trip attached).
alter table public.notifications drop constraint if exists notifications_type_check;
alter table public.notifications add constraint notifications_type_check check (type = any (array[
  'like', 'comment', 'follow', 'story_like', 'trip_request', 'trip_request_accepted', 'trip_request_declined',
  'reel_like', 'reel_comment', 'reel_reply', 'reel_mention', 'reel_new', 'post_reply', 'post_mention',
  'post_tag', 'comment_like', 'verification_approved', 'verification_rejected', 'verification_revoked'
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
  or (type = any (array['verification_approved', 'verification_rejected', 'verification_revoked']))
);

-- A member sends their government ID for review. The ID number itself never arrives here: only
-- its last 4 characters and the app's SHA-256 of it, which is HMAC'd with the Vault secret.
create or replace function public.submit_govt_id_verification(
  p_id_type text,
  p_full_name text,
  p_dob date,
  p_id_last4 text,
  p_id_hash text,
  p_front_path text,
  p_back_path text,
  p_selfie_path text,
  p_consent boolean
)
returns jsonb
language plpgsql
volatile
security definer
set search_path = public, extensions, pg_temp
as $$
declare
  v_uid uuid := auth.uid();
  v_type text := lower(btrim(coalesce(p_id_type, '')));
  v_name text := btrim(regexp_replace(coalesce(p_full_name, ''), '\s+', ' ', 'g'));
  v_last4 text := upper(btrim(coalesce(p_id_last4, '')));
  v_hash text := lower(btrim(coalesce(p_id_hash, '')));
  v_front text := nullif(btrim(coalesce(p_front_path, '')), '');
  v_back text := nullif(btrim(coalesce(p_back_path, '')), '');
  v_selfie text := nullif(btrim(coalesce(p_selfie_path, '')), '');
  v_pepper text;
  v_stored_hash text;
  v_row public.verification_requests%rowtype;
begin
  if v_uid is null then
    raise exception 'Sign in to verify your ID.' using errcode = '42501';
  end if;
  if exists (select 1 from public.profiles p where p.id = v_uid and p.is_verified) then
    raise exception 'Your profile is already verified.' using errcode = '22023';
  end if;
  if exists (
    select 1 from public.verification_requests v
    where v.user_id = v_uid and v.status = 'pending' and v.id_type is not null
  ) then
    raise exception 'Your verification request is already being reviewed.' using errcode = '23505';
  end if;
  if v_type not in ('aadhaar', 'pan', 'passport', 'driving_licence', 'voter_id') then
    raise exception 'Choose the type of government ID.' using errcode = '22023';
  end if;
  if char_length(v_name) not between 2 and 100 then
    raise exception 'Enter your full name exactly as it appears on the ID.' using errcode = '22023';
  end if;
  if p_dob is null or p_dob > (public.caspian_today() - interval '18 years')::date then
    raise exception 'You must be 18 or older to host or join trips.' using errcode = '22023';
  end if;
  if p_dob < (public.caspian_today() - interval '110 years')::date then
    raise exception 'Check the date of birth on your ID.' using errcode = '22023';
  end if;
  if v_last4 !~ '^[A-Z0-9]{4}$' or (v_type = 'aadhaar' and v_last4 !~ '^[0-9]{4}$') then
    raise exception 'The ID number could not be read. Please enter it again.' using errcode = '22023';
  end if;
  if v_hash !~ '^[0-9a-f]{64}$' then
    raise exception 'The ID number could not be read. Please enter it again.' using errcode = '22023';
  end if;
  if not coalesce(p_consent, false) then
    raise exception 'Please agree to the ID check to continue.' using errcode = '22023';
  end if;

  -- Each photo must be a file this member uploaded into their own folder of the private bucket.
  if v_front is null or v_front not like v_uid::text || '/%'
    or not exists (select 1 from storage.objects o where o.bucket_id = 'verification-docs' and o.name = v_front) then
    raise exception 'Add a clear photo of the front of your ID.' using errcode = '22023';
  end if;
  -- Aadhaar, driving licence and voter ID have two printed sides; PAN and passport need only one.
  if (v_back is null and v_type in ('aadhaar', 'driving_licence', 'voter_id'))
    or (v_back is not null and (
      v_back not like v_uid::text || '/%'
      or not exists (select 1 from storage.objects o where o.bucket_id = 'verification-docs' and o.name = v_back)
    )) then
    raise exception 'Add a clear photo of the back of your ID.' using errcode = '22023';
  end if;
  if v_selfie is null or v_selfie not like v_uid::text || '/%'
    or not exists (select 1 from storage.objects o where o.bucket_id = 'verification-docs' and o.name = v_selfie) then
    raise exception 'Add a live selfie so we can match you to the ID.' using errcode = '22023';
  end if;
  if v_front = v_selfie or v_front = v_back or v_back = v_selfie then
    raise exception 'Use a different photo for each side of the ID and for the selfie.' using errcode = '22023';
  end if;

  if (select count(*) from public.verification_requests v
      where v.user_id = v_uid and v.created_at > now() - interval '24 hours') >= 3 then
    raise exception 'You have sent 3 requests today. Please try again tomorrow.' using errcode = '54000';
  end if;

  select s.decrypted_secret into v_pepper from vault.decrypted_secrets s where s.name = 'caspian_id_hash_pepper';
  if v_pepper is null then
    raise exception 'ID verification is not available right now. Please try again later.' using errcode = 'P0001';
  end if;
  v_stored_hash := encode(hmac(v_hash, v_pepper, 'sha256'), 'hex');

  -- One government ID, one account: pending, approved and revoked IDs of other accounts are taken.
  if exists (
    select 1 from public.verification_requests v
    where v.id_hash = v_stored_hash and v.user_id <> v_uid and v.status in ('pending', 'approved', 'revoked')
  ) then
    raise exception 'This ID is already linked to another Caspian Pal account. If it is yours, contact support.'
      using errcode = '23505';
  end if;

  -- A note-only request from before ID checks gives way to this one.
  update public.verification_requests
  set status = 'rejected', reviewed_at = now(), rejection_reason = 'Replaced by a government ID check.'
  where user_id = v_uid and status = 'pending' and id_type is null;

  begin
    insert into public.verification_requests (
      user_id, note, id_type, full_name_on_id, dob_on_id, id_last4, id_hash,
      front_path, back_path, selfie_path, consent_accepted_at
    )
    values (v_uid, '', v_type, v_name, p_dob, v_last4, v_stored_hash, v_front, v_back, v_selfie, now())
    returning * into v_row;
  exception when unique_violation then
    raise exception 'This ID is already linked to another Caspian Pal account. If it is yours, contact support.'
      using errcode = '23505';
  end;

  insert into public.verification_audit_log (request_id, user_id, actor_id, action)
  values (v_row.id, v_uid, v_uid, 'submitted');

  return jsonb_build_object(
    'id', v_row.id, 'status', v_row.status, 'created_at', v_row.created_at,
    'id_type', v_row.id_type, 'id_last4', v_row.id_last4
  );
end;
$$;

-- The review queue for admins: newest decisions first, pending oldest first. No ID hashes.
create or replace function public.admin_list_verifications(p_status text default 'pending', p_limit integer default 50)
returns jsonb
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $$
declare
  v_status text := lower(coalesce(nullif(btrim(p_status), ''), 'pending'));
  v_limit integer := least(greatest(coalesce(p_limit, 50), 1), 200);
  v_rows jsonb;
begin
  if not public.caspian_is_admin() then
    raise exception 'Only Caspian Pal admins can review ID verifications.' using errcode = '42501';
  end if;
  if v_status not in ('pending', 'approved', 'rejected', 'revoked', 'all') then
    raise exception 'Unknown status.' using errcode = '22023';
  end if;

  select coalesce(jsonb_agg(row_data order by pending_rank, sort_key), '[]'::jsonb) into v_rows
  from (
    select
      case when v.status = 'pending' then 0 else 1 end as pending_rank,
      case when v.status = 'pending' then extract(epoch from v.created_at) else -extract(epoch from coalesce(v.reviewed_at, v.created_at)) end as sort_key,
      jsonb_build_object(
        'id', v.id,
        'user_id', v.user_id,
        'status', v.status,
        'note', v.note,
        'id_type', v.id_type,
        'full_name_on_id', v.full_name_on_id,
        'dob_on_id', v.dob_on_id,
        'id_last4', v.id_last4,
        'front_path', v.front_path,
        'back_path', v.back_path,
        'selfie_path', v.selfie_path,
        'consent_accepted_at', v.consent_accepted_at,
        'rejection_reason', v.rejection_reason,
        'created_at', v.created_at,
        'reviewed_at', v.reviewed_at,
        'reviewer_username', (select r.username from public.profiles r where r.id = v.reviewed_by),
        'username', p.username,
        'full_name', p.full_name,
        'avatar_url', p.avatar_url,
        'joined_at', p.created_at,
        'is_verified', p.is_verified,
        'attempts', (select count(*) from public.verification_requests a where a.user_id = v.user_id),
        'same_id_elsewhere', (
          select count(*) from public.verification_requests d
          where v.id_hash is not null and d.id_hash = v.id_hash and d.user_id <> v.user_id
        ),
        'history', coalesce((
          select jsonb_agg(jsonb_build_object('action', h.action, 'reason', h.reason, 'at', h.created_at) order by h.created_at desc)
          from (select * from public.verification_audit_log l where l.user_id = v.user_id order by l.created_at desc limit 6) h
        ), '[]'::jsonb)
      ) as row_data
    from public.verification_requests v
    join public.profiles p on p.id = v.user_id
    where v_status = 'all' or v.status = v_status
    order by case when v.status = 'pending' then v.created_at end asc nulls last,
             coalesce(v.reviewed_at, v.created_at) desc
    limit v_limit
  ) listed;
  return v_rows;
end;
$$;

-- Approve, reject (with a reason) or revoke (with a reason). Logs it and tells the member.
create or replace function public.admin_review_verification(p_request_id uuid, p_decision text, p_reason text default '')
returns jsonb
language plpgsql
volatile
security definer
set search_path = public, pg_temp
as $$
declare
  v_admin uuid := auth.uid();
  v_decision text := lower(btrim(coalesce(p_decision, '')));
  v_reason text := btrim(coalesce(p_reason, ''));
  v_row public.verification_requests%rowtype;
  v_admin_name text;
  v_status text;
  v_type text;
  v_text text;
begin
  if not public.caspian_is_admin() then
    raise exception 'Only Caspian Pal admins can review ID verifications.' using errcode = '42501';
  end if;
  if v_decision not in ('approve', 'reject', 'revoke') then
    raise exception 'Choose approve, reject or revoke.' using errcode = '22023';
  end if;
  if char_length(v_reason) > 300 then
    raise exception 'Keep the reason under 300 characters.' using errcode = '22023';
  end if;

  select * into v_row from public.verification_requests where id = p_request_id for update;
  if not found then
    raise exception 'This request no longer exists.' using errcode = 'P0002';
  end if;

  if v_decision = 'approve' then
    if v_row.status <> 'pending' then
      raise exception 'This request was already %.', v_row.status using errcode = '22023';
    end if;
    if v_row.id_type is null or v_row.front_path is null or v_row.selfie_path is null then
      raise exception 'This request has no government ID. Reject it and ask for an ID check.' using errcode = '22023';
    end if;
    v_status := 'approved';
    v_type := 'verification_approved';
    v_text := 'Your government ID is verified. You can now host and join trips.';
  elsif v_decision = 'reject' then
    if v_row.status <> 'pending' then
      raise exception 'This request was already %.', v_row.status using errcode = '22023';
    end if;
    if char_length(v_reason) < 3 then
      raise exception 'Add a short reason so the member knows what to fix.' using errcode = '22023';
    end if;
    v_status := 'rejected';
    v_type := 'verification_rejected';
    v_text := left('Your ID check was not approved: ' || v_reason, 300);
  else
    if v_row.status <> 'approved' then
      raise exception 'Only an approved verification can be revoked.' using errcode = '22023';
    end if;
    if char_length(v_reason) < 3 then
      raise exception 'Add a short reason for removing the verified badge.' using errcode = '22023';
    end if;
    v_status := 'revoked';
    v_type := 'verification_revoked';
    v_text := left('Your verified badge was removed: ' || v_reason, 300);
  end if;

  update public.verification_requests
  set status = v_status,
      reviewed_by = v_admin,
      reviewed_at = now(),
      rejection_reason = case when v_status = 'approved' then null else v_reason end
  where id = p_request_id
  returning * into v_row;

  insert into public.verification_audit_log (request_id, user_id, actor_id, action, reason)
  values (v_row.id, v_row.user_id, v_admin, v_status, v_reason);

  if v_row.user_id <> v_admin then
    select username into v_admin_name from public.profiles where id = v_admin;
    insert into public.notifications (recipient_id, actor_id, actor_username, type, text)
    values (v_row.user_id, v_admin, coalesce(nullif(v_admin_name, ''), 'Caspian Pal'), v_type, v_text);
  end if;

  return jsonb_build_object(
    'id', v_row.id, 'status', v_row.status, 'reviewed_at', v_row.reviewed_at,
    'is_verified', (select p.is_verified from public.profiles p where p.id = v_row.user_id)
  );
end;
$$;

-- ---------------------------------------------------------------------------------------------
-- 3. Verified to host or join; "Extra trusted" trips
-- ---------------------------------------------------------------------------------------------
alter table public.trips
  add column if not exists trusted_only boolean not null default false,
  add column if not exists est_cab integer not null default 0,
  add column if not exists est_stay integer not null default 0,
  add column if not exists est_trek integer not null default 0,
  add column if not exists est_food integer not null default 0;
alter table public.trips drop constraint if exists trips_estimates_range;
alter table public.trips add constraint trips_estimates_range check (
  est_cab between 0 and 10000000 and est_stay between 0 and 10000000
  and est_trek between 0 and 10000000 and est_food between 0 and 10000000
);
grant insert (trusted_only, est_cab, est_stay, est_trek, est_food) on public.trips to authenticated;
grant update (trusted_only, est_cab, est_stay, est_trek, est_food) on public.trips to authenticated;

create or replace function public.caspian_prepare_new_trip()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  host_gender text;
  open_trip_count integer;
begin
  -- Server-owned fields: clients cannot choose these.
  new.status := 'Planning';
  new.budget_spent := 0;
  new.companions_count := 0;
  new.group_chat_id := null;
  new.created_at := now();
  new.updated_at := now();
  new.title := trim(new.title);
  new.destination := trim(new.destination);
  new.origin_city := nullif(trim(coalesce(new.origin_city, '')), '');
  new.description := trim(coalesce(new.description, ''));

  -- Members (requests with a signed-in user) must have a verified government ID to host.
  if auth.uid() is not null and not exists (
    select 1 from public.profiles p where p.id = new.creator_id and p.is_verified
  ) then
    raise exception 'Verify your government ID to host trips.' using errcode = '42501';
  end if;

  -- Validate everything we can before taking a trip code, so rejected trips
  -- do not leave gaps in the CP-TRIP-### sequence.
  if char_length(new.title) not between 3 and 80 then
    raise exception 'Trip title must be 3–80 characters.' using errcode = '22023';
  end if;
  if char_length(new.destination) not between 2 and 80 then
    raise exception 'Destination must be 2–80 characters.' using errcode = '22023';
  end if;
  if new.end_date < new.start_date or new.end_date - new.start_date > 90 then
    raise exception 'End date must be on or after the start date, and trips can last up to 90 days.' using errcode = '22023';
  end if;
  if new.start_date < public.caspian_today() then
    raise exception 'The start date cannot be in the past.' using errcode = '22023';
  end if;
  if new.start_date > public.caspian_today() + 365 then
    raise exception 'Trips can be planned up to one year ahead.' using errcode = '22023';
  end if;

  select gender into host_gender from public.profiles where id = new.creator_id;
  if not public.caspian_trip_host_gender_ok(host_gender, new.gender_preference) then
    raise exception '% trips can only be hosted by % members.',
      new.gender_preference,
      case new.gender_preference when 'Girls Only' then 'female' else 'male' end
      using errcode = '42501';
  end if;

  select count(*) into open_trip_count
  from public.trips
  where creator_id = new.creator_id and status = 'Planning';
  if open_trip_count >= 5 then
    raise exception 'You can host up to 5 open trips at a time. Lock or complete one first.' using errcode = '54000';
  end if;

  new.trip_code := public.caspian_next_trip_code();
  return new;
end;
$$;

drop policy if exists "Members create their own trips" on public.trips;
create policy "Members create their own trips"
  on public.trips for insert to authenticated
  with check (
    creator_id = auth.uid()
    and exists (select 1 from public.profiles p where p.id = auth.uid() and p.is_verified)
  );

-- Trip details, including the route estimates and "Extra trusted", lock once companions are locked.
create or replace function public.caspian_guard_trip_update()
returns trigger
language plpgsql
security invoker
set search_path = public, pg_temp
as $$
declare
  host_gender text;
  details_changed boolean;
begin
  new.updated_at := now();
  if new.max_companions is distinct from old.max_companions
    and new.max_companions < new.companions_count then
    raise exception 'Max companions cannot be lower than the % companion(s) already on this trip.', new.companions_count
      using errcode = '22023';
  end if;

  if current_user not in ('authenticated', 'anon') then
    return new;
  end if;

  details_changed := new.title is distinct from old.title
    or new.destination is distinct from old.destination
    or new.origin_city is distinct from old.origin_city
    or new.start_date is distinct from old.start_date
    or new.end_date is distinct from old.end_date
    or new.budget_per_person is distinct from old.budget_per_person
    or new.max_companions is distinct from old.max_companions
    or new.gender_preference is distinct from old.gender_preference
    or new.verified_only is distinct from old.verified_only
    or new.trusted_only is distinct from old.trusted_only
    or new.est_cab is distinct from old.est_cab
    or new.est_stay is distinct from old.est_stay
    or new.est_trek is distinct from old.est_trek
    or new.est_food is distinct from old.est_food
    or new.description is distinct from old.description;
  if details_changed and old.status <> 'Planning' then
    raise exception 'Trip details are locked once companions are locked.' using errcode = '42501';
  end if;
  if new.start_date is distinct from old.start_date and new.start_date < public.caspian_today() then
    raise exception 'The start date cannot be in the past.' using errcode = '22023';
  end if;
  if new.gender_preference is distinct from old.gender_preference then
    if old.companions_count > 0 then
      raise exception 'Who can join cannot change after companions have joined.' using errcode = '42501';
    end if;
    select gender into host_gender from public.profiles where id = new.creator_id;
    if not public.caspian_trip_host_gender_ok(host_gender, new.gender_preference) then
      raise exception '% trips can only be hosted by % members.',
        new.gender_preference,
        case new.gender_preference when 'Girls Only' then 'female' else 'male' end
        using errcode = '42501';
    end if;
  end if;
  return new;
end;
$$;

-- Who may ask to join: everyone now needs a verified government ID, and "Extra trusted" trips
-- also need at least one completed trip.
create or replace function public.caspian_trip_join_block_code(p_trip_id uuid, p_user_id uuid)
returns text
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $$
declare
  trip_row public.trips%rowtype;
  profile_row public.profiles%rowtype;
  pending_count integer;
begin
  if p_user_id is null then
    return 'signed_out';
  end if;
  select * into trip_row from public.trips where id = p_trip_id;
  if not found then
    return 'not_found';
  end if;
  if trip_row.creator_id = p_user_id then
    return 'own_trip';
  end if;
  if exists (select 1 from public.trip_members m where m.trip_id = p_trip_id and m.user_id = p_user_id) then
    return 'already_member';
  end if;
  if trip_row.status <> 'Planning' then
    return 'closed';
  end if;
  if trip_row.start_date < public.caspian_today() then
    return 'started';
  end if;
  if trip_row.companions_count >= trip_row.max_companions then
    return 'full';
  end if;
  if exists (select 1 from public.profiles p where p.id = trip_row.creator_id and p.blocked_users @> array[p_user_id])
    or exists (select 1 from public.profiles p where p.id = p_user_id and p.blocked_users @> array[trip_row.creator_id])
    or exists (
      select 1 from public.blocked_users b
      where (b.user_id = trip_row.creator_id and b.blocked_user_id = p_user_id)
         or (b.user_id = p_user_id and b.blocked_user_id = trip_row.creator_id)
    ) then
    return 'blocked';
  end if;
  select * into profile_row from public.profiles where id = p_user_id;
  if not found then
    return 'no_profile';
  end if;
  if not coalesce(profile_row.is_verified, false) then
    return 'not_verified';
  end if;
  if trip_row.gender_preference = 'Girls Only' and coalesce(profile_row.gender, '') <> 'Female' then
    return 'girls_only';
  end if;
  if trip_row.gender_preference = 'Boys Only' and coalesce(profile_row.gender, '') <> 'Male' then
    return 'boys_only';
  end if;
  if trip_row.trusted_only and not exists (
    select 1 from public.trip_members m
    join public.trips t on t.id = m.trip_id
    where m.user_id = p_user_id and t.status = 'Trip Completed' and t.id <> p_trip_id
  ) then
    return 'trusted_only';
  end if;
  select count(*) into pending_count
  from public.trip_requests
  where requester_id = p_user_id and status = 'pending' and trip_id <> p_trip_id;
  if pending_count >= 20 then
    return 'too_many_pending';
  end if;
  return null;
end;
$$;

create or replace function public.caspian_trip_join_block_reason(p_trip_id uuid)
returns text
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select case
    when block.code is null then null
    when block.code = 'signed_out' then 'Sign in to request to join this trip.'
    when block.code = 'not_found' then 'This trip is no longer available.'
    when block.code = 'own_trip' then 'You are hosting this trip.'
    when block.code = 'already_member' then 'You are already on this trip.'
    when block.code = 'closed' then 'This trip is no longer accepting companions.'
    when block.code = 'started' then 'This trip has already started.'
    when block.code = 'full' then 'This trip is full.'
    when block.code = 'no_profile' then 'Complete your profile before requesting to join.'
    when block.code = 'not_verified' then 'Verify your government ID to join trips.'
    when block.code = 'girls_only' then 'This trip is for girls only.'
    when block.code = 'boys_only' then 'This trip is for boys only.'
    when block.code = 'trusted_only' then 'This host only accepts travellers who have completed a Caspian Pal trip.'
    when block.code = 'verified_only' then 'Verify your government ID to join trips.'
    when block.code = 'host_verified_only' then 'Verify your government ID to join trips.'
    when block.code = 'too_many_pending' then 'You have 20 pending trip requests. Wait for replies or withdraw some first.'
    else 'You cannot request to join this trip.'
  end
  from (select public.caspian_trip_join_block_code(p_trip_id, auth.uid()) as code) as block;
$$;

-- The host's own settings ("verified only", "extra trusted") decide who may send requests; they
-- do not stop the host from accepting a request already sent. A member who lost verification
-- can no longer be accepted.
create or replace function public.caspian_respond_to_trip_request(p_request_id uuid, p_accept boolean)
returns public.trip_requests
language plpgsql
volatile
security definer
set search_path = public, pg_temp
as $$
declare
  request_row public.trip_requests%rowtype;
  trip_row public.trips%rowtype;
  block_code text;
begin
  if auth.uid() is null then
    raise exception 'Sign in to manage trip requests.' using errcode = '42501';
  end if;

  select * into request_row from public.trip_requests where id = p_request_id for update;
  if not found then
    raise exception 'This request no longer exists.' using errcode = 'P0002';
  end if;

  select * into trip_row from public.trips where id = request_row.trip_id for update;
  if not found or trip_row.creator_id is distinct from auth.uid() then
    raise exception 'Only the trip creator can respond to join requests.' using errcode = '42501';
  end if;

  if request_row.status <> 'pending' then
    raise exception 'This request was already %.', request_row.status using errcode = '22023';
  end if;

  if not coalesce(p_accept, false) then
    update public.trip_requests
    set status = 'rejected', responded_at = now()
    where id = p_request_id
    returning * into request_row;
    return request_row;
  end if;

  block_code := public.caspian_trip_join_block_code(trip_row.id, request_row.requester_id);
  if block_code is not null and block_code not in ('too_many_pending', 'host_verified_only', 'trusted_only') then
    raise exception '%', case block_code
      when 'full' then 'This trip is already full. Increase max companions or lock the trip.'
      when 'closed' then 'Companions are locked for this trip.'
      when 'started' then 'This trip has already started.'
      when 'already_member' then 'This member is already on the trip.'
      when 'girls_only' then 'This trip is for girls only.'
      when 'boys_only' then 'This trip is for boys only.'
      when 'not_verified' then 'This member is no longer verified, so they cannot join trips.'
      when 'verified_only' then 'This member is no longer verified, so they cannot join trips.'
      else 'This member can no longer join this trip.'
    end using errcode = '22023';
  end if;

  update public.trip_requests
  set status = 'accepted', responded_at = now()
  where id = p_request_id
  returning * into request_row;

  insert into public.trip_members (trip_id, user_id, role)
  values (trip_row.id, request_row.requester_id, 'member')
  on conflict (trip_id, user_id) do nothing;

  return request_row;
end;
$$;

-- ---------------------------------------------------------------------------------------------
-- 4. Multi-stop routes
-- ---------------------------------------------------------------------------------------------
create table if not exists public.trip_stops (
  id uuid primary key default gen_random_uuid(),
  trip_id uuid not null references public.trips(id) on delete cascade,
  stop_order smallint not null,
  place_name text not null,
  country text not null default '',
  lat double precision,
  lng double precision,
  arrival_date date,
  departure_date date,
  travel_mode text,
  created_at timestamptz not null default now(),
  constraint trip_stops_order_range check (stop_order between 0 and 19),
  constraint trip_stops_place_length check (char_length(btrim(place_name)) between 2 and 120),
  constraint trip_stops_country_length check (char_length(country) <= 60),
  constraint trip_stops_coords_valid check (
    (lat is null) = (lng is null)
    and (lat is null or (lat between -90 and 90 and lng between -180 and 180))
  ),
  constraint trip_stops_dates_valid check (arrival_date is null or departure_date is null or departure_date >= arrival_date),
  constraint trip_stops_mode_valid check (travel_mode is null or travel_mode in ('flight', 'train', 'road', 'trek', 'sea')),
  constraint trip_stops_trip_order_key unique (trip_id, stop_order)
);

alter table public.trip_stops enable row level security;
drop policy if exists "Members read the stops of trips they can see" on public.trip_stops;
create policy "Members read the stops of trips they can see"
  on public.trip_stops for select to authenticated
  using (exists (select 1 from public.trips t where t.id = trip_stops.trip_id));
revoke all on public.trip_stops from anon, authenticated;
grant select on public.trip_stops to authenticated;

-- Replaces a trip's whole route at once (the host, while the trip is in Planning).
-- p_stops: [{ place_name, country, lat, lng, arrival_date, departure_date, travel_mode }, …]
create or replace function public.caspian_set_trip_stops(p_trip_id uuid, p_stops jsonb)
returns integer
language plpgsql
volatile
security definer
set search_path = public, pg_temp
as $$
declare
  trip_row public.trips%rowtype;
  stop_count integer;
begin
  if auth.uid() is null then
    raise exception 'Sign in to change the route.' using errcode = '42501';
  end if;
  select * into trip_row from public.trips where id = p_trip_id for update;
  if not found then
    raise exception 'This trip is no longer available.' using errcode = 'P0002';
  end if;
  if trip_row.creator_id <> auth.uid() then
    raise exception 'Only the host can change the route.' using errcode = '42501';
  end if;
  if trip_row.status <> 'Planning' then
    raise exception 'The route is locked once companions are locked.' using errcode = '42501';
  end if;
  if p_stops is null or jsonb_typeof(p_stops) <> 'array' then
    raise exception 'Send the route as a list of stops.' using errcode = '22023';
  end if;
  stop_count := jsonb_array_length(p_stops);
  if stop_count > 20 then
    raise exception 'A route can have up to 20 stops.' using errcode = '22023';
  end if;
  if exists (
    select 1 from jsonb_array_elements(p_stops) as stop(value)
    where (nullif(stop.value ->> 'arrival_date', '')::date is not null
           and nullif(stop.value ->> 'arrival_date', '')::date not between trip_row.start_date and trip_row.end_date)
       or (nullif(stop.value ->> 'departure_date', '')::date is not null
           and nullif(stop.value ->> 'departure_date', '')::date not between trip_row.start_date and trip_row.end_date)
  ) then
    raise exception 'Stop dates must be within the trip dates.' using errcode = '22023';
  end if;

  delete from public.trip_stops where trip_id = p_trip_id;
  insert into public.trip_stops (trip_id, stop_order, place_name, country, lat, lng, arrival_date, departure_date, travel_mode)
  select
    p_trip_id,
    (stop.n - 1)::smallint,
    btrim(coalesce(stop.value ->> 'place_name', '')),
    left(btrim(coalesce(stop.value ->> 'country', '')), 60),
    nullif(stop.value ->> 'lat', '')::double precision,
    nullif(stop.value ->> 'lng', '')::double precision,
    nullif(stop.value ->> 'arrival_date', '')::date,
    nullif(stop.value ->> 'departure_date', '')::date,
    case when stop.n = 1 then null else nullif(stop.value ->> 'travel_mode', '') end
  from jsonb_array_elements(p_stops) with ordinality as stop(value, n);
  return stop_count;
end;
$$;

-- ---------------------------------------------------------------------------------------------
-- 5. Expenses
-- ---------------------------------------------------------------------------------------------
create table if not exists public.trip_expenses (
  id uuid primary key default gen_random_uuid(),
  trip_id uuid not null references public.trips(id) on delete cascade,
  paid_by uuid not null references public.profiles(id) on delete cascade,
  created_by uuid not null references public.profiles(id) on delete cascade,
  category text not null,
  title text not null,
  amount numeric(12, 2) not null,
  split_type text not null default 'equal',
  expense_date date not null default public.caspian_today(),
  created_at timestamptz not null default now(),
  constraint trip_expenses_category_valid check (category in ('cab', 'stay', 'trek', 'food', 'other')),
  constraint trip_expenses_title_length check (char_length(btrim(title)) between 1 and 80),
  constraint trip_expenses_amount_range check (amount > 0 and amount <= 10000000),
  constraint trip_expenses_split_valid check (split_type in ('equal', 'custom'))
);
create index if not exists trip_expenses_trip_idx on public.trip_expenses (trip_id, expense_date desc, created_at desc);

create table if not exists public.trip_expense_shares (
  expense_id uuid not null references public.trip_expenses(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  share_amount numeric(12, 2) not null,
  is_settled boolean not null default false,
  settled_at timestamptz,
  primary key (expense_id, user_id),
  constraint trip_expense_shares_amount_range check (share_amount >= 0)
);
create index if not exists trip_expense_shares_user_idx on public.trip_expense_shares (user_id);

alter table public.trip_expenses enable row level security;
alter table public.trip_expense_shares enable row level security;
drop policy if exists "Trip members read expenses" on public.trip_expenses;
create policy "Trip members read expenses"
  on public.trip_expenses for select to authenticated
  using (public.caspian_is_trip_member(trip_id));
drop policy if exists "Trip members read expense shares" on public.trip_expense_shares;
create policy "Trip members read expense shares"
  on public.trip_expense_shares for select to authenticated
  using (exists (
    select 1 from public.trip_expenses e
    where e.id = trip_expense_shares.expense_id and public.caspian_is_trip_member(e.trip_id)
  ));
revoke all on public.trip_expenses, public.trip_expense_shares from anon, authenticated;
grant select on public.trip_expenses, public.trip_expense_shares to authenticated;

-- Adds an expense and its shares. Equal splits go to the paisa (left-over paise go to the payer
-- first); custom splits ([{ user_id, amount }]) must add up to the total. The payer's own share
-- is settled from the start.
create or replace function public.add_trip_expense(
  p_trip_id uuid,
  p_title text,
  p_category text,
  p_amount numeric,
  p_split_type text default 'equal',
  p_shares jsonb default null,
  p_paid_by uuid default null,
  p_expense_date date default null
)
returns uuid
language plpgsql
volatile
security definer
set search_path = public, pg_temp
as $$
declare
  v_uid uuid := auth.uid();
  trip_row public.trips%rowtype;
  v_amount numeric(12, 2) := round(coalesce(p_amount, 0), 2);
  v_split text := lower(coalesce(nullif(btrim(p_split_type), ''), 'equal'));
  v_category text := lower(btrim(coalesce(p_category, '')));
  v_title text := btrim(coalesce(p_title, ''));
  v_payer uuid := coalesce(p_paid_by, auth.uid());
  v_people uuid[];
  v_count integer;
  v_cents bigint;
  v_base bigint;
  v_extra bigint;
  v_expense uuid;
  v_custom_total numeric(12, 2);
begin
  if v_uid is null then
    raise exception 'Sign in to add expenses.' using errcode = '42501';
  end if;
  select * into trip_row from public.trips where id = p_trip_id;
  if not found or not exists (select 1 from public.trip_members m where m.trip_id = p_trip_id and m.user_id = v_uid) then
    raise exception 'Only trip companions can add expenses.' using errcode = '42501';
  end if;
  if trip_row.status = 'Trip Completed' then
    raise exception 'Expenses are locked once the trip is completed.' using errcode = '42501';
  end if;
  if v_category not in ('cab', 'stay', 'trek', 'food', 'other') then
    raise exception 'Choose a category.' using errcode = '22023';
  end if;
  if char_length(v_title) not between 1 and 80 then
    raise exception 'Give the expense a short name.' using errcode = '22023';
  end if;
  if v_amount <= 0 or v_amount > 10000000 then
    raise exception 'Enter an amount between ₹0.01 and ₹1,00,00,000.' using errcode = '22023';
  end if;
  if v_split not in ('equal', 'custom') then
    raise exception 'Split equally or by custom amounts.' using errcode = '22023';
  end if;
  if not exists (select 1 from public.trip_members m where m.trip_id = p_trip_id and m.user_id = v_payer) then
    raise exception 'The person who paid must be on the trip.' using errcode = '22023';
  end if;
  if v_payer <> v_uid and trip_row.creator_id <> v_uid then
    raise exception 'Only the host can add an expense paid by someone else.' using errcode = '42501';
  end if;

  insert into public.trip_expenses (trip_id, paid_by, created_by, category, title, amount, split_type, expense_date)
  values (p_trip_id, v_payer, v_uid, v_category, v_title, v_amount, v_split,
          coalesce(p_expense_date, public.caspian_today()))
  returning id into v_expense;

  if v_split = 'equal' then
    -- Everyone on the trip, or the listed people ([uuid, …] or [{ user_id }, …]).
    if p_shares is null or jsonb_typeof(p_shares) <> 'array' or jsonb_array_length(p_shares) = 0 then
      select array_agg(m.user_id order by (m.user_id <> v_payer), m.joined_at, m.user_id) into v_people
      from public.trip_members m where m.trip_id = p_trip_id;
    else
      select array_agg(distinct_people.user_id order by (distinct_people.user_id <> v_payer), distinct_people.user_id) into v_people
      from (
        select distinct coalesce(item.value ->> 'user_id', item.value #>> '{}')::uuid as user_id
        from jsonb_array_elements(p_shares) as item(value)
      ) distinct_people;
      if exists (
        select 1 from unnest(v_people) as person(id)
        where not exists (select 1 from public.trip_members m where m.trip_id = p_trip_id and m.user_id = person.id)
      ) then
        raise exception 'Everyone in the split must be on the trip.' using errcode = '22023';
      end if;
    end if;
    v_count := coalesce(array_length(v_people, 1), 0);
    if v_count = 0 then
      raise exception 'Choose who shares this expense.' using errcode = '22023';
    end if;
    v_cents := (v_amount * 100)::bigint;
    v_base := v_cents / v_count;
    v_extra := v_cents - v_base * v_count;
    insert into public.trip_expense_shares (expense_id, user_id, share_amount, is_settled, settled_at)
    select v_expense, person.id,
           ((v_base + case when person.n <= v_extra then 1 else 0 end)::numeric / 100)::numeric(12, 2),
           person.id = v_payer,
           case when person.id = v_payer then now() end
    from unnest(v_people) with ordinality as person(id, n)
    where v_base + case when person.n <= v_extra then 1 else 0 end > 0;
  else
    if p_shares is null or jsonb_typeof(p_shares) <> 'array' or jsonb_array_length(p_shares) = 0 then
      raise exception 'Add how much each person owes.' using errcode = '22023';
    end if;
    if exists (
      select 1 from jsonb_array_elements(p_shares) as item(value)
      where coalesce((item.value ->> 'amount')::numeric, -1) < 0
         or not exists (
           select 1 from public.trip_members m
           where m.trip_id = p_trip_id and m.user_id = (item.value ->> 'user_id')::uuid
         )
    ) then
      raise exception 'Everyone in the split must be on the trip, with an amount of ₹0 or more.' using errcode = '22023';
    end if;
    if (select count(*) from jsonb_array_elements(p_shares)) <> (
      select count(distinct item.value ->> 'user_id') from jsonb_array_elements(p_shares) as item(value)
    ) then
      raise exception 'List each person once.' using errcode = '22023';
    end if;
    select coalesce(sum(round((item.value ->> 'amount')::numeric, 2)), 0) into v_custom_total
    from jsonb_array_elements(p_shares) as item(value);
    if v_custom_total <> v_amount then
      raise exception 'The shares add up to ₹%, but the expense is ₹%.', v_custom_total, v_amount using errcode = '22023';
    end if;
    insert into public.trip_expense_shares (expense_id, user_id, share_amount, is_settled, settled_at)
    select v_expense, (item.value ->> 'user_id')::uuid, round((item.value ->> 'amount')::numeric, 2),
           (item.value ->> 'user_id')::uuid = v_payer,
           case when (item.value ->> 'user_id')::uuid = v_payer then now() end
    from jsonb_array_elements(p_shares) as item(value)
    where round((item.value ->> 'amount')::numeric, 2) > 0;
  end if;

  return v_expense;
end;
$$;

-- Settles up between two members: every open share one owes the other, both ways. The person
-- who is owed (or the host) confirms it; p_settled = false undoes it.
create or replace function public.settle_trip_share(p_trip_id uuid, p_debtor uuid, p_creditor uuid, p_settled boolean default true)
returns integer
language plpgsql
volatile
security definer
set search_path = public, pg_temp
as $$
declare
  v_uid uuid := auth.uid();
  trip_row public.trips%rowtype;
  changed integer;
begin
  if v_uid is null then
    raise exception 'Sign in to settle up.' using errcode = '42501';
  end if;
  select * into trip_row from public.trips where id = p_trip_id;
  if not found or not exists (select 1 from public.trip_members m where m.trip_id = p_trip_id and m.user_id = v_uid) then
    raise exception 'Only trip companions can settle up.' using errcode = '42501';
  end if;
  if p_debtor is null or p_creditor is null or p_debtor = p_creditor then
    raise exception 'Choose who paid whom.' using errcode = '22023';
  end if;
  if v_uid <> p_creditor and v_uid <> trip_row.creator_id then
    raise exception 'Only the person being paid (or the host) can mark this as settled.' using errcode = '42501';
  end if;

  update public.trip_expense_shares s
  set is_settled = coalesce(p_settled, true),
      settled_at = case when coalesce(p_settled, true) then now() end
  from public.trip_expenses e
  where e.id = s.expense_id
    and e.trip_id = p_trip_id
    and s.is_settled is distinct from coalesce(p_settled, true)
    and (
      (s.user_id = p_debtor and e.paid_by = p_creditor)
      or (s.user_id = p_creditor and e.paid_by = p_debtor)
    );
  get diagnostics changed = row_count;
  return changed;
end;
$$;

-- Removes an expense: whoever added or paid it, or the host, until the trip is completed.
create or replace function public.delete_trip_expense(p_expense_id uuid)
returns boolean
language plpgsql
volatile
security definer
set search_path = public, pg_temp
as $$
declare
  v_uid uuid := auth.uid();
  expense_row public.trip_expenses%rowtype;
  trip_row public.trips%rowtype;
begin
  if v_uid is null then
    raise exception 'Sign in to change expenses.' using errcode = '42501';
  end if;
  select * into expense_row from public.trip_expenses where id = p_expense_id;
  if not found then
    raise exception 'This expense no longer exists.' using errcode = 'P0002';
  end if;
  select * into trip_row from public.trips where id = expense_row.trip_id;
  if v_uid not in (expense_row.created_by, expense_row.paid_by, trip_row.creator_id) then
    raise exception 'Only whoever added or paid this expense, or the host, can remove it.' using errcode = '42501';
  end if;
  if trip_row.status = 'Trip Completed' then
    raise exception 'Expenses are locked once the trip is completed.' using errcode = '42501';
  end if;
  delete from public.trip_expenses where id = p_expense_id;
  return true;
end;
$$;

-- ---------------------------------------------------------------------------------------------
-- 6. Pushes for verification decisions (text only, like trip pushes)
-- ---------------------------------------------------------------------------------------------
create or replace function public.caspian_push_activity_targets(p_ids uuid[])
returns table (token text, user_id uuid, tag text, title text, body text, channel text, data jsonb)
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select t.token, t.user_id, 'notification:' || n.id,
         case
           when n.type in ('like', 'reel_like', 'story_like', 'comment_like') then 'New like'
           when n.type in ('comment', 'reel_comment') then 'New comment'
           when n.type in ('post_reply', 'reel_reply') then 'New reply'
           when n.type in ('post_mention', 'reel_mention') then 'New mention'
           when n.type = 'post_tag' then 'New tag'
           when n.type = 'follow' then 'New follower'
           when n.type = 'reel_new' then 'New Reel'
           when n.type = 'trip_request' then 'Trip join request'
           when n.type = 'trip_request_accepted' then 'Trip request accepted'
           when n.type = 'trip_request_declined' then 'Trip request declined'
           when n.type like 'verification\_%' then 'ID verification'
           else 'Caspian'
         end,
         left(
           case when n.type like 'trip\_%' or n.type like 'verification\_%' then n."text"
                else n.actor_username || ' ' || n."text" end,
           240
         ),
         'activity',
         jsonb_build_object(
           'kind', 'notification',
           'id', n.id::text,
           'type', n.type,
           'post_id', coalesce(n.post_id::text, ''),
           'post_comment_id', coalesce(n.post_comment_id::text, ''),
           'story_id', coalesce(n.story_id::text, ''),
           'trip_id', coalesce(n.trip_id::text, ''),
           'reel_id', coalesce(n.reel_id::text, ''),
           'reel_comment_id', coalesce(n.reel_comment_id::text, ''),
           'actor_id', n.actor_id::text
         )
  from public.notifications n
  join public.profiles p on p.id = n.recipient_id
  join public.user_push_tokens t on t.user_id = n.recipient_id
  where n.id = any(coalesce(p_ids, '{}'))
    and not n.is_read
    and n.created_at >= now() - interval '10 minutes'
    and public.caspian_reel_notice_allowed(n.recipient_id, n.actor_id, public.caspian_notice_pref(n.type))
    and (
      n.type in ('reel_new', 'trip_request', 'trip_request_accepted', 'trip_request_declined')
      or n.type like 'verification\_%'
      or (
        (
          coalesce(p.privacy_settings -> 'notifications' ->> 'only_verified', 'false') <> 'true'
          or exists (select 1 from public.profiles a where a.id = n.actor_id and coalesce(a.is_verified, false))
        )
        and (
          coalesce(p.privacy_settings -> 'notifications' ->> 'only_following', 'false') <> 'true'
          or exists (
            select 1 from public.follows f
            where f.follower_id = n.recipient_id and f.following_id = n.actor_id and f.status = 'accepted'
          )
        )
      )
    )
  order by n.created_at, t.token
  limit 2000;
$$;

-- ---------------------------------------------------------------------------------------------
-- Function access
-- ---------------------------------------------------------------------------------------------
revoke all on function public.caspian_after_trip_member_insert() from public, anon, authenticated;
revoke all on function public.caspian_guard_profile_safety_fields() from public, anon, authenticated;
revoke all on function public.caspian_prepare_verification_request() from public, anon, authenticated;
revoke all on function public.caspian_apply_verification_decision() from public, anon, authenticated;
revoke all on function public.caspian_prepare_new_trip() from public, anon, authenticated;
revoke all on function public.caspian_guard_trip_update() from public, anon, authenticated;
revoke all on function public.caspian_trip_join_block_code(uuid, uuid) from public, anon, authenticated;
revoke all on function public.caspian_push_activity_targets(uuid[]) from public, anon, authenticated;
grant execute on function public.caspian_push_activity_targets(uuid[]) to service_role;

revoke all on function public.caspian_is_admin() from public, anon;
revoke all on function public.submit_govt_id_verification(text, text, date, text, text, text, text, text, boolean) from public, anon;
revoke all on function public.admin_list_verifications(text, integer) from public, anon;
revoke all on function public.admin_review_verification(uuid, text, text) from public, anon;
revoke all on function public.caspian_trip_join_block_reason(uuid) from public, anon;
revoke all on function public.caspian_respond_to_trip_request(uuid, boolean) from public, anon;
revoke all on function public.caspian_set_trip_stops(uuid, jsonb) from public, anon;
revoke all on function public.add_trip_expense(uuid, text, text, numeric, text, jsonb, uuid, date) from public, anon;
revoke all on function public.settle_trip_share(uuid, uuid, uuid, boolean) from public, anon;
revoke all on function public.delete_trip_expense(uuid) from public, anon;
grant execute on function public.caspian_is_admin() to authenticated;
grant execute on function public.submit_govt_id_verification(text, text, date, text, text, text, text, text, boolean) to authenticated;
grant execute on function public.admin_list_verifications(text, integer) to authenticated;
grant execute on function public.admin_review_verification(uuid, text, text) to authenticated;
grant execute on function public.caspian_trip_join_block_reason(uuid) to authenticated;
grant execute on function public.caspian_respond_to_trip_request(uuid, boolean) to authenticated;
grant execute on function public.caspian_set_trip_stops(uuid, jsonb) to authenticated;
grant execute on function public.add_trip_expense(uuid, text, text, numeric, text, jsonb, uuid, date) to authenticated;
grant execute on function public.settle_trip_share(uuid, uuid, uuid, boolean) to authenticated;
grant execute on function public.delete_trip_expense(uuid) to authenticated;

notify pgrst, 'reload schema';
