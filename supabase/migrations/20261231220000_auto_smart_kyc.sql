-- Automatic ID checks, and the nightly clean-up of deleted accounts' files.
--
-- 1. The app now checks an ID before it is sent: a live selfie must show one clear face, and the
--    photo of the card must read as that kind of government ID, with the number and the name the
--    member typed. The results come with the request (p_auto_checks) and are kept with it.
-- 2. When every check passed, the request is approved at once (review_mode 'auto') and the member
--    is verified straight away. These checks run on the member's phone, so the server adds its own
--    guardrails before it trusts them:
--      - only ID photos (a DigiLocker document stays with the review team),
--      - the name on the ID shares a word with the profile name,
--      - no badge of theirs was ever revoked, and no person turned them down in the last 30 days,
--      - and everything the ID check already enforces: their own uploaded photos, one active
--        request per ID across all accounts, 3 requests a day, 18 or older.
--    Anything else waits for a person, as before.
-- 3. Admins audit automatic approvals: admin_list_verifications('auto') lists the ones nobody has
--    looked at yet, admin_review_verification(id, 'confirm') marks one as checked, and 'revoke'
--    still takes a badge away.
-- 4. caspian_run_media_purge() asks the purge-deleted-media function to remove deleted accounts'
--    files, every night at 03:27 UTC (10 minutes after the account purge). It does nothing until
--    the Vault secrets purge_media_url and purge_media_secret exist.
--
-- Safe to run more than once.

-- ---------------------------------------------------------------------------------------------
-- 1. Columns
-- ---------------------------------------------------------------------------------------------

alter table public.verification_requests add column if not exists auto_checks jsonb;
alter table public.verification_requests add column if not exists review_mode text not null default 'manual';
alter table public.verification_requests add column if not exists audited_at timestamptz;
alter table public.verification_requests add column if not exists audited_by uuid references public.profiles(id) on delete set null;

do $$
begin
  if not exists (select 1 from pg_constraint where conrelid = 'public.verification_requests'::regclass and conname = 'verification_requests_review_mode_check') then
    alter table public.verification_requests add constraint verification_requests_review_mode_check
      check (review_mode in ('manual', 'auto'));
  end if;
end;
$$;

create index if not exists verification_requests_auto_audit_idx
  on public.verification_requests (reviewed_at desc)
  where review_mode = 'auto' and audited_at is null;

alter table public.verification_audit_log drop constraint if exists verification_audit_action_valid;
alter table public.verification_audit_log add constraint verification_audit_action_valid
  check (action in ('submitted', 'approved', 'rejected', 'revoked', 'auto_approved', 'audited'));

-- ---------------------------------------------------------------------------------------------
-- 2. Helpers
-- ---------------------------------------------------------------------------------------------

-- The words of a name, lower case, letters only, two letters or more.
create or replace function public.caspian_name_tokens(p_name text)
returns text[]
language sql
immutable
set search_path = public, pg_temp
as $$
  select coalesce(array_agg(distinct word), '{}'::text[])
  from regexp_split_to_table(lower(regexp_replace(coalesce(p_name, ''), '[^[:alpha:]]+', ' ', 'g')), '\s+') as word
  where char_length(word) >= 2;
$$;

-- A check result counts only when it is a real JSON true.
create or replace function public.caspian_check_flag(p_checks jsonb, p_key text)
returns boolean
language sql
immutable
set search_path = public, pg_temp
as $$
  select case when jsonb_typeof(p_checks -> p_key) = 'boolean' then (p_checks -> p_key)::boolean else false end;
$$;

-- Keeps only the known check results, each as its own type, so nothing else can be stored.
create or replace function public.caspian_clean_id_checks(p_checks jsonb)
returns jsonb
language plpgsql
immutable
set search_path = public, pg_temp
as $$
declare
  v_key text;
  v_out jsonb := '{}'::jsonb;
begin
  if p_checks is null or jsonb_typeof(p_checks) <> 'object' then
    return null;
  end if;
  if jsonb_typeof(p_checks -> 'engine') = 'string' then
    v_out := v_out || jsonb_build_object('engine', left(p_checks ->> 'engine', 40));
  end if;
  foreach v_key in array array['face_verified', 'ocr_doc_matched', 'id_number_matched', 'name_matched',
    'profile_name_matched', 'screenshot_suspect', 'manual_fallback', 'face_check_unavailable'] loop
    if jsonb_typeof(p_checks -> v_key) = 'boolean' then
      v_out := v_out || jsonb_build_object(v_key, (p_checks ->> v_key)::boolean);
    end if;
  end loop;
  if jsonb_typeof(p_checks -> 'face_count') = 'number' then
    v_out := v_out || jsonb_build_object('face_count', least(greatest(floor((p_checks ->> 'face_count')::numeric), 0), 20)::int);
  end if;
  if jsonb_typeof(p_checks -> 'name_score') = 'number' then
    v_out := v_out || jsonb_build_object('name_score', round(least(greatest((p_checks ->> 'name_score')::numeric, 0), 1), 2));
  end if;
  if jsonb_typeof(p_checks -> 'ocr_confidence') = 'number' then
    v_out := v_out || jsonb_build_object('ocr_confidence', round(least(greatest((p_checks ->> 'ocr_confidence')::numeric, 0), 100)));
  end if;
  return v_out;
end;
$$;

revoke all on function public.caspian_name_tokens(text) from public, anon, authenticated;
revoke all on function public.caspian_check_flag(jsonb, text) from public, anon, authenticated;
revoke all on function public.caspian_clean_id_checks(jsonb) from public, anon, authenticated;

-- ---------------------------------------------------------------------------------------------
-- 3. The shared ID check, now with the automatic checks
-- ---------------------------------------------------------------------------------------------

drop function if exists public.submit_govt_id_verification(text, text, date, text, text, text, text, text, boolean);
drop function if exists public.submit_digilocker_document(text, text, date, text, text, text, text, boolean, text);
drop function if exists public.caspian_submit_id_check(text, text, date, text, text, text, text, text, boolean, text, text);

create or replace function public.caspian_submit_id_check(
  p_id_type text,
  p_full_name text,
  p_dob date,
  p_id_last4 text,
  p_id_hash text,
  p_front_path text,
  p_back_path text,
  p_selfie_path text,
  p_consent boolean,
  p_source text,
  p_document_ref text,
  p_auto_checks jsonb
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
  v_source text := lower(btrim(coalesce(p_source, 'id_photos')));
  v_ref text := nullif(btrim(coalesce(p_document_ref, '')), '');
  v_checks jsonb := public.caspian_clean_id_checks(p_auto_checks);
  v_profile_name text;
  v_auto boolean := false;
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
  if v_source not in ('id_photos', 'digilocker_document') then
    raise exception 'Choose how you want to verify.' using errcode = '22023';
  end if;
  if v_source = 'digilocker_document' and v_type not in ('aadhaar', 'pan', 'driving_licence') then
    raise exception 'DigiLocker documents can be Aadhaar, PAN or a driving licence.' using errcode = '22023';
  end if;
  if v_ref is not null and (v_source <> 'digilocker_document' or v_ref !~ '^[a-z0-9][a-z0-9.]{2,59}-[A-Z]{3,8}$') then
    raise exception 'Check the DigiLocker document reference.' using errcode = '22023';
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
    raise exception '%', case when v_source = 'digilocker_document' then 'Add the document from your DigiLocker app.'
      else 'Add a clear photo of the front of your ID.' end using errcode = '22023';
  end if;
  -- Aadhaar, driving licence and voter ID have two printed sides; PAN and passport need only one.
  if (v_back is null and v_source = 'id_photos' and v_type in ('aadhaar', 'driving_licence', 'voter_id'))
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
      front_path, back_path, selfie_path, consent_accepted_at, source, document_ref, auto_checks
    )
    values (v_uid, '', v_type, v_name, p_dob, v_last4, v_stored_hash, v_front, v_back, v_selfie, now(), v_source, v_ref, v_checks)
    returning * into v_row;
  exception when unique_violation then
    raise exception 'This ID is already linked to another Caspian Pal account. If it is yours, contact support.'
      using errcode = '23505';
  end;

  insert into public.verification_audit_log (request_id, user_id, actor_id, action)
  values (v_row.id, v_uid, v_uid, 'submitted');

  -- Approve at once when every check on the phone passed and the server's own guardrails hold.
  select p.full_name into v_profile_name from public.profiles p where p.id = v_uid;
  v_auto := v_source = 'id_photos'
    and coalesce(v_checks ->> 'engine', '') = 'caspian-kyc-1'
    and public.caspian_check_flag(v_checks, 'face_verified')
    and public.caspian_check_flag(v_checks, 'ocr_doc_matched')
    and public.caspian_check_flag(v_checks, 'id_number_matched')
    and public.caspian_check_flag(v_checks, 'name_matched')
    and not public.caspian_check_flag(v_checks, 'manual_fallback')
    and public.caspian_name_tokens(v_name) && public.caspian_name_tokens(v_profile_name)
    and not exists (select 1 from public.verification_requests v where v.user_id = v_uid and v.status = 'revoked')
    and not exists (
      select 1 from public.verification_requests v
      where v.user_id = v_uid and v.status = 'rejected' and v.reviewed_by is not null
        and v.reviewed_at > now() - interval '30 days'
    )
    and exists (select 1 from public.profiles p where p.id = v_uid and coalesce(p.account_status, 'active') = 'active');

  if v_auto then
    update public.verification_requests
    set status = 'approved', reviewed_at = now(), reviewed_by = null, rejection_reason = null, review_mode = 'auto'
    where id = v_row.id
    returning * into v_row;
    insert into public.verification_audit_log (request_id, user_id, actor_id, action, reason)
    values (v_row.id, v_uid, null, 'auto_approved', 'Every automatic check passed.');
  end if;

  return jsonb_build_object(
    'id', v_row.id, 'status', v_row.status, 'created_at', v_row.created_at, 'reviewed_at', v_row.reviewed_at,
    'id_type', v_row.id_type, 'id_last4', v_row.id_last4, 'source', v_row.source, 'review_mode', v_row.review_mode,
    'is_verified', (select p.is_verified from public.profiles p where p.id = v_uid)
  );
end;
$$;

revoke all on function public.caspian_submit_id_check(text, text, date, text, text, text, text, text, boolean, text, text, jsonb) from public, anon, authenticated;

-- p_auto_checks is optional, so an older app that sends the first nine arguments still works
-- (its requests wait for a person).
create or replace function public.submit_govt_id_verification(
  p_id_type text,
  p_full_name text,
  p_dob date,
  p_id_last4 text,
  p_id_hash text,
  p_front_path text,
  p_back_path text,
  p_selfie_path text,
  p_consent boolean,
  p_auto_checks jsonb default null
)
returns jsonb
language sql
volatile
security definer
set search_path = public, pg_temp
as $$
  select public.caspian_submit_id_check(p_id_type, p_full_name, p_dob, p_id_last4, p_id_hash,
    p_front_path, p_back_path, p_selfie_path, p_consent, 'id_photos', null, p_auto_checks);
$$;

create or replace function public.submit_digilocker_document(
  p_id_type text,
  p_full_name text,
  p_dob date,
  p_id_last4 text,
  p_id_hash text,
  p_document_path text,
  p_selfie_path text,
  p_consent boolean,
  p_document_ref text default null,
  p_auto_checks jsonb default null
)
returns jsonb
language sql
volatile
security definer
set search_path = public, pg_temp
as $$
  select public.caspian_submit_id_check(p_id_type, p_full_name, p_dob, p_id_last4, p_id_hash,
    p_document_path, null, p_selfie_path, p_consent, 'digilocker_document', p_document_ref, p_auto_checks);
$$;

revoke all on function public.submit_govt_id_verification(text, text, date, text, text, text, text, text, boolean, jsonb) from public, anon;
revoke all on function public.submit_digilocker_document(text, text, date, text, text, text, text, boolean, text, jsonb) from public, anon;
grant execute on function public.submit_govt_id_verification(text, text, date, text, text, text, text, text, boolean, jsonb) to authenticated;
grant execute on function public.submit_digilocker_document(text, text, date, text, text, text, text, boolean, text, jsonb) to authenticated;

-- ---------------------------------------------------------------------------------------------
-- 4. Admin review: the automatic approvals to audit
-- ---------------------------------------------------------------------------------------------

-- p_status 'auto': automatic approvals nobody has checked yet, newest first.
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
  if v_status not in ('pending', 'auto', 'approved', 'rejected', 'revoked', 'all') then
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
        'source', v.source,
        'document_ref', v.document_ref,
        'review_mode', v.review_mode,
        'auto_checks', v.auto_checks,
        'audited_at', v.audited_at,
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
    where v_status = 'all'
      or (v_status = 'auto' and v.status = 'approved' and v.review_mode = 'auto' and v.audited_at is null)
      or (v_status not in ('all', 'auto') and v.status = v_status)
    order by case when v.status = 'pending' then v.created_at end asc nulls last,
             coalesce(v.reviewed_at, v.created_at) desc
    limit v_limit
  ) listed;
  return v_rows;
end;
$$;

-- 'confirm' marks an automatic approval as checked by a person. Approve, reject and revoke work
-- as before; revoking an automatic approval takes the badge away like any other.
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
  if v_decision not in ('approve', 'reject', 'revoke', 'confirm') then
    raise exception 'Choose approve, reject, revoke or confirm.' using errcode = '22023';
  end if;
  if char_length(v_reason) > 300 then
    raise exception 'Keep the reason under 300 characters.' using errcode = '22023';
  end if;

  select * into v_row from public.verification_requests where id = p_request_id for update;
  if not found then
    raise exception 'This request no longer exists.' using errcode = 'P0002';
  end if;

  if v_decision = 'confirm' then
    if v_row.status <> 'approved' or v_row.review_mode <> 'auto' then
      raise exception 'Only an automatic approval can be confirmed.' using errcode = '22023';
    end if;
    update public.verification_requests
    set audited_at = coalesce(audited_at, now()), audited_by = coalesce(audited_by, v_admin)
    where id = p_request_id
    returning * into v_row;
    insert into public.verification_audit_log (request_id, user_id, actor_id, action, reason)
    values (v_row.id, v_row.user_id, v_admin, 'audited', v_reason);
    return jsonb_build_object(
      'id', v_row.id, 'status', v_row.status, 'reviewed_at', v_row.reviewed_at, 'audited_at', v_row.audited_at,
      'is_verified', (select p.is_verified from public.profiles p where p.id = v_row.user_id)
    );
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
      rejection_reason = case when v_status = 'approved' then null else v_reason end,
      audited_at = case when review_mode = 'auto' then coalesce(audited_at, now()) else audited_at end,
      audited_by = case when review_mode = 'auto' then coalesce(audited_by, v_admin) else audited_by end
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

revoke all on function public.admin_list_verifications(text, integer) from public, anon;
revoke all on function public.admin_review_verification(uuid, text, text) from public, anon;
grant execute on function public.admin_list_verifications(text, integer) to authenticated;
grant execute on function public.admin_review_verification(uuid, text, text) to authenticated;

-- ---------------------------------------------------------------------------------------------
-- 5. Deleted accounts' files, every night
-- ---------------------------------------------------------------------------------------------
-- pg_net sends the call after this returns; only the shared secret leaves the database. Returns the
-- pg_net request id, or null when the Vault secrets are missing or pg_net is not there.
create or replace function public.caspian_run_media_purge()
returns bigint
language plpgsql
volatile
security definer
set search_path = public, pg_temp
as $$
declare
  v_url text;
  v_secret text;
  v_request bigint;
begin
  begin
    select decrypted_secret into v_url from vault.decrypted_secrets where name = 'purge_media_url' limit 1;
    select decrypted_secret into v_secret from vault.decrypted_secrets where name = 'purge_media_secret' limit 1;
    if coalesce(v_url, '') = '' or coalesce(v_secret, '') = '' then
      return null;
    end if;
    select net.http_post(
      url := v_url,
      body := '{}'::jsonb,
      headers := jsonb_build_object('Content-Type', 'application/json', 'x-purge-secret', v_secret),
      timeout_milliseconds := 60000
    ) into v_request;
  exception when others then
    raise warning 'The media purge call was skipped: %', sqlerrm;
    return null;
  end;
  return v_request;
end;
$$;

revoke all on function public.caspian_run_media_purge() from public, anon, authenticated;
grant execute on function public.caspian_run_media_purge() to service_role;

do $$
begin
  if exists (select 1 from pg_extension where extname = 'pg_cron') then
    begin
      perform cron.unschedule(j.jobid) from cron.job j where j.jobname = 'caspian-purge-deleted-media';
      perform cron.schedule('caspian-purge-deleted-media', '27 3 * * *', 'select public.caspian_run_media_purge();');
    exception when others then
      raise notice 'Could not schedule the nightly media purge (%).', sqlerrm;
    end;
  else
    raise notice 'pg_cron is not available here, so run caspian_run_media_purge() on a schedule another way.';
  end if;
end;
$$;
