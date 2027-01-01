-- Co-traveller records for a trip: adults with a government ID, children (1 to 17) with a proof or
-- their verified parent's word. Additive: names and seats stay in trip_host_party and party_size.
-- No client reads these tables; the functions below show a record only to its host and to admins.
-- A document is kept only until an admin decides, then the app removes it from storage.

create table if not exists public.trip_lead_details (
  trip_id uuid primary key references public.trips(id) on delete cascade,
  host_dob date not null,
  home_city text not null default '',
  updated_at timestamptz not null default now()
);

create table if not exists public.trip_co_travellers (
  id uuid primary key,
  trip_id uuid not null references public.trips(id) on delete cascade,
  host_id uuid not null,
  full_name text not null,
  dob date not null,
  relation text not null,
  gender text not null,
  doc_type text not null,
  doc_path text,
  status text not null default 'pending',
  reason text not null default '',
  consent_at timestamptz not null default now(),
  created_at timestamptz not null default now(),
  reviewed_at timestamptz,
  reviewed_by uuid,
  constraint trip_co_travellers_doc_type check (doc_type in ('government_id', 'birth_certificate', 'school_id', 'parent')),
  constraint trip_co_travellers_status check (status in ('pending', 'approved', 'rejected', 'parent_linked'))
);
create index if not exists trip_co_travellers_trip_idx on public.trip_co_travellers (trip_id);
create index if not exists trip_co_travellers_pending_idx on public.trip_co_travellers (created_at) where status = 'pending';

alter table public.trip_lead_details enable row level security;
alter table public.trip_co_travellers enable row level security;
revoke all on public.trip_lead_details from public, anon, authenticated;
revoke all on public.trip_co_travellers from public, anon, authenticated;

create or replace function public.caspian_set_trip_travellers(
  p_trip_id uuid, p_host_dob date, p_home_city text, p_travellers jsonb, p_consent boolean
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_today date := (now() at time zone 'Asia/Kolkata')::date;
  v_list jsonb := coalesce(p_travellers, '[]'::jsonb);
  v_item jsonb;
  v_id uuid;
  v_dob date;
  v_age int;
  v_type text;
  v_path text;
  v_name text;
  v_old public.trip_co_travellers%rowtype;
  v_ids uuid[] := '{}';
  v_removed jsonb := '[]'::jsonb;
begin
  if v_uid is null or not exists (select 1 from public.trips t where t.id = p_trip_id and t.creator_id = v_uid) then
    raise exception 'Only the host can change these details.' using errcode = '42501';
  end if;
  if p_host_dob is null or extract(year from age(v_today, p_host_dob)) not between 18 and 110 then
    raise exception 'The lead traveller must be 18 or older.' using errcode = '22023';
  end if;
  if jsonb_typeof(v_list) <> 'array' or jsonb_array_length(v_list) > 5 then
    raise exception 'You can bring up to 5 co-travellers.' using errcode = '22023';
  end if;
  if jsonb_array_length(v_list) > 0 and p_consent is not true then
    raise exception 'Confirm you have permission to add these people.' using errcode = '22023';
  end if;

  insert into public.trip_lead_details (trip_id, host_dob, home_city)
  values (p_trip_id, p_host_dob, left(btrim(coalesce(p_home_city, '')), 80))
  on conflict (trip_id) do update set host_dob = excluded.host_dob, home_city = excluded.home_city, updated_at = now();

  for v_item in select value from jsonb_array_elements(v_list) loop
    v_id := (v_item->>'id')::uuid;
    v_dob := (v_item->>'dob')::date;
    v_name := btrim(regexp_replace(coalesce(v_item->>'name', ''), '\s+', ' ', 'g'));
    v_type := coalesce(v_item->>'doc_type', '');
    v_path := nullif(v_item->>'doc_path', '');
    if v_id is null or v_dob is null or char_length(v_name) not between 2 and 80 then
      raise exception 'Add a name and date of birth for each co-traveller.' using errcode = '22023';
    end if;
    v_age := extract(year from age(v_today, v_dob));
    if v_age between 1 and 17 then
      if v_type not in ('birth_certificate', 'school_id', 'parent') or coalesce(v_item->>'relation', '') not in ('Child', 'Family') then
        raise exception 'For a child, choose a birth certificate, school ID or your own verified account.' using errcode = '22023';
      end if;
      if v_type = 'parent' and not exists (select 1 from public.profiles p where p.id = v_uid and p.is_verified) then
        raise exception 'Verify your own ID to vouch for a child.' using errcode = '22023';
      end if;
    elsif v_age between 18 and 110 then
      if v_type <> 'government_id' or coalesce(v_item->>'relation', '') not in ('Friend', 'Spouse', 'Partner', 'Family', 'Colleague') then
        raise exception 'Adults need a government ID.' using errcode = '22023';
      end if;
    else
      raise exception 'Check the date of birth of each co-traveller.' using errcode = '22023';
    end if;
    if v_path is not null and (v_path not like v_uid::text || '/co/%'
      or not exists (select 1 from storage.objects o where o.bucket_id = 'verification-docs' and o.name = v_path)) then
      raise exception 'A document did not upload. Add it again.' using errcode = '22023';
    end if;

    select * into v_old from public.trip_co_travellers where id = v_id;
    if found and v_old.trip_id <> p_trip_id then
      raise exception 'Only the host can change these details.' using errcode = '42501';
    end if;
    -- The same person with the same proof keeps the earlier decision.
    if found and v_path is null and v_old.doc_type = v_type and v_old.dob = v_dob and v_old.full_name = v_name then
      update public.trip_co_travellers set relation = v_item->>'relation', gender = coalesce(v_item->>'gender', '') where id = v_id;
    else
      if v_type <> 'parent' and v_path is null then
        raise exception 'Add the document for %.', v_name using errcode = '22023';
      end if;
      if found and v_old.doc_path is not null and v_old.doc_path is distinct from v_path then
        v_removed := v_removed || to_jsonb(v_old.doc_path);
      end if;
      insert into public.trip_co_travellers (id, trip_id, host_id, full_name, dob, relation, gender, doc_type, doc_path, status)
      values (v_id, p_trip_id, v_uid, v_name, v_dob, v_item->>'relation', coalesce(v_item->>'gender', ''), v_type,
        case when v_type = 'parent' then null else v_path end, case when v_type = 'parent' then 'parent_linked' else 'pending' end)
      on conflict (id) do update set full_name = excluded.full_name, dob = excluded.dob, relation = excluded.relation,
        gender = excluded.gender, doc_type = excluded.doc_type, doc_path = excluded.doc_path, status = excluded.status,
        reason = '', consent_at = now(), reviewed_at = null, reviewed_by = null;
    end if;
    v_ids := v_ids || v_id;
  end loop;

  with gone as (
    delete from public.trip_co_travellers where trip_id = p_trip_id and not (id = any (v_ids)) returning doc_path
  )
  select v_removed || coalesce(jsonb_agg(doc_path) filter (where doc_path is not null), '[]'::jsonb) into v_removed from gone;
  return v_removed;
end;
$$;

-- For the host editing the trip. Document paths are not returned.
create or replace function public.caspian_my_trip_travellers(p_trip_id uuid)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select case when exists (select 1 from public.trips t where t.id = p_trip_id and t.creator_id = auth.uid()) then
    jsonb_build_object(
      'host_dob', (select d.host_dob from public.trip_lead_details d where d.trip_id = p_trip_id),
      'home_city', (select d.home_city from public.trip_lead_details d where d.trip_id = p_trip_id),
      'travellers', coalesce((select jsonb_agg(jsonb_build_object('id', c.id, 'name', c.full_name, 'dob', c.dob, 'relation', c.relation,
          'gender', c.gender, 'doc_type', c.doc_type, 'status', c.status, 'reason', c.reason) order by c.created_at, c.id)
        from public.trip_co_travellers c where c.trip_id = p_trip_id), '[]'::jsonb))
  end;
$$;

create or replace function public.caspian_admin_list_co_travellers()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if not public.caspian_is_admin() then
    raise exception 'Only the team can open this.' using errcode = '42501';
  end if;
  return coalesce((select jsonb_agg(jsonb_build_object('id', c.id, 'name', c.full_name, 'dob', c.dob, 'relation', c.relation,
      'doc_type', c.doc_type, 'doc_path', c.doc_path, 'trip_title', t.title, 'host_username', p.username, 'created_at', c.created_at)
      order by c.created_at)
    from public.trip_co_travellers c
    join public.trips t on t.id = c.trip_id
    left join public.profiles p on p.id = c.host_id
    where c.status = 'pending'), '[]'::jsonb);
end;
$$;

-- Returns the document's path so the reviewing app can delete the file.
create or replace function public.caspian_admin_review_co_traveller(p_id uuid, p_approve boolean, p_reason text default '')
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_path text;
  v_reason text := left(btrim(coalesce(p_reason, '')), 300);
begin
  if not public.caspian_is_admin() then
    raise exception 'Only the team can open this.' using errcode = '42501';
  end if;
  if p_approve is not true and v_reason = '' then
    raise exception 'Say why it is rejected.' using errcode = '22023';
  end if;
  select doc_path into v_path from public.trip_co_travellers where id = p_id and status = 'pending' for update;
  if not found then
    raise exception 'This one has already been decided.' using errcode = '22023';
  end if;
  update public.trip_co_travellers
    set status = case when p_approve then 'approved' else 'rejected' end, reason = case when p_approve then '' else v_reason end,
        doc_path = null, reviewed_at = now(), reviewed_by = auth.uid()
    where id = p_id;
  return v_path;
end;
$$;

revoke all on function public.caspian_set_trip_travellers(uuid, date, text, jsonb, boolean) from public, anon;
revoke all on function public.caspian_my_trip_travellers(uuid) from public, anon;
revoke all on function public.caspian_admin_list_co_travellers() from public, anon;
revoke all on function public.caspian_admin_review_co_traveller(uuid, boolean, text) from public, anon;
grant execute on function public.caspian_set_trip_travellers(uuid, date, text, jsonb, boolean) to authenticated;
grant execute on function public.caspian_my_trip_travellers(uuid) to authenticated;
grant execute on function public.caspian_admin_list_co_travellers() to authenticated;
grant execute on function public.caspian_admin_review_co_traveller(uuid, boolean, text) to authenticated;

-- A host may remove a co-traveller document they replaced or took off a trip.
drop policy if exists "Hosts delete their co-traveller documents" on storage.objects;
create policy "Hosts delete their co-traveller documents"
  on storage.objects for delete to authenticated
  using (bucket_id = 'verification-docs' and (storage.foldername(name))[1] = auth.uid()::text and (storage.foldername(name))[2] = 'co');

-- Removing a file needs read access to it, so the host may also read their own co-traveller folder.
drop policy if exists "Hosts read their co-traveller documents" on storage.objects;
create policy "Hosts read their co-traveller documents"
  on storage.objects for select to authenticated
  using (bucket_id = 'verification-docs' and (storage.foldername(name))[1] = auth.uid()::text and (storage.foldername(name))[2] = 'co');
