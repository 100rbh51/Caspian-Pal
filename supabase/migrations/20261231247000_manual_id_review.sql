-- Government ID checks are approved by a person only.
--
-- 20261231220000 approved a request at once when the checks run on the member's phone all passed.
-- Those results come from the phone, so they can be faked, and a Verified badge must mean a person
-- looked at the ID. This redefines caspian_submit_id_check without that step: every new request
-- stays 'pending' until an admin reviews it (admin_review_verification). The phone's check results
-- are still stored with the request, for the reviewer. Older app versions that send the results are
-- covered too, because the decision is made here.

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

  -- The request waits for the safety team: nothing here approves it (admin_review_verification does).

  return jsonb_build_object(
    'id', v_row.id, 'status', v_row.status, 'created_at', v_row.created_at, 'reviewed_at', v_row.reviewed_at,
    'id_type', v_row.id_type, 'id_last4', v_row.id_last4, 'source', v_row.source, 'review_mode', v_row.review_mode,
    'is_verified', (select p.is_verified from public.profiles p where p.id = v_uid)
  );
end;
$$;

revoke all on function public.caspian_submit_id_check(text, text, date, text, text, text, text, text, boolean, text, text, jsonb) from public, anon, authenticated;

notify pgrst, 'reload schema';
