-- Categories 16, 17, 19, 20, 22 hardening:
-- business logic constraints, DB timeouts, tamper-resistant structured audit logging,
-- rejection-sampled CSPRNG pickup codes (no modulo bias), and document access auditing.

-- 1. Extend audit_logs with severity & correlation_id, enforce UTC default, and block tampering.
alter table public.audit_logs
  add column if not exists severity text not null default 'info'
    check (severity in ('info', 'warn', 'error', 'security')),
  add column if not exists correlation_id uuid not null default gen_random_uuid();
alter table public.audit_logs alter column created_at set default timezone('utc', now());
create index if not exists audit_logs_severity_idx on public.audit_logs (severity, created_at desc);

create or replace function public.prevent_audit_log_mutation() returns trigger
language plpgsql set search_path = public as $$
begin
  raise exception 'Audit logs are append-only';
end $$;
drop trigger if exists immutable_audit_logs on public.audit_logs;
create trigger immutable_audit_logs
  before update or delete on public.audit_logs
  for each row execute function public.prevent_audit_log_mutation();
revoke execute on function public.prevent_audit_log_mutation() from public, anon, authenticated;

-- Log role changes with severity = 'security'.
create or replace function public.log_role_change() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.role is distinct from old.role then
    insert into public.audit_logs (actor_id, action, target_id, severity, details)
    values (
      auth.uid(),
      'profile_role_changed',
      new.id,
      'security',
      jsonb_build_object('old_role', old.role, 'new_role', new.role)
    );
  end if;
  return new;
end $$;
revoke execute on function public.log_role_change() from public, anon, authenticated;

-- 2. Admin-only document access audit RPC (never logs signed URLs or tokens).
create or replace function public.log_licence_view(p_owner uuid) returns void
language plpgsql security definer
set search_path = public
set statement_timeout = '5s'
set lock_timeout = '3s'
as $$
begin
  if not public.is_admin() then raise exception 'Not allowed'; end if;
  if p_owner is null or not exists (
    select 1 from public.pharmacy_applications where owner_id = p_owner
  ) then
    raise exception 'Application not found';
  end if;
  insert into public.audit_logs (actor_id, action, target_id, severity, details)
  values (auth.uid(), 'licence_document_viewed', p_owner, 'security', '{}'::jsonb);
end $$;
revoke execute on function public.log_licence_view(uuid) from public, anon;
grant execute on function public.log_licence_view(uuid) to authenticated;

-- 3. Add DB timeouts to read RPCs.
create or replace function public.nearby_pharmacies(p_medicine uuid, p_lat float8, p_lng float8, p_radius int, p_packs int)
returns table(inventory_id uuid, name text, address text, distance_m float8, price numeric, available int, checked_at timestamptz, reservable boolean)
language sql stable security definer
set search_path = public, extensions
set statement_timeout = '5s'
as $$
  select i.id, p.name, p.address,
    st_distance(p.location, st_point(p_lng, p_lat)::geography),
    i.price, i.quantity - i.reserved_quantity, i.stock_checked_at, p.owner_id is not null
  from public.inventory i
  join public.pharmacies p on p.id = i.pharmacy_id
  where p_medicine is not null
    and p_lat is not null and p_lat <> 'NaN'::float8 and p_lat between 6 and 38
    and p_lng is not null and p_lng <> 'NaN'::float8 and p_lng between 68 and 98
    and i.medicine_id = p_medicine
    and p.is_verified
    and i.quantity - i.reserved_quantity >= least(greatest(coalesce(p_packs, 1), 1), 10)
    and st_dwithin(p.location, st_point(p_lng, p_lat)::geography, least(greatest(coalesce(p_radius, 5000), 1), 10000))
  order by 4
  limit 50 $$;

create or replace function public.list_reservations(p_staff boolean)
returns table(id uuid, status text, total numeric, expires_at timestamptz, medicine text, packs int, prescription boolean, who text, code text)
language sql stable security definer
set search_path = public
set statement_timeout = '5s'
as $$
  select r.id, r.status, r.total_amount, r.expires_at, m.name, x.quantity, m.prescription_required,
    case when p_staff is true then coalesce(pr.full_name, 'Deleted user') else p.name end,
    case when p_staff is true then null else c.code end
  from public.reservations r
  join public.reservation_items x on x.reservation_id = r.id
  join public.inventory i on i.id = x.inventory_id
  join public.medicines m on m.id = i.medicine_id
  join public.pharmacies p on p.id = r.pharmacy_id
  left join public.profiles pr on pr.id = r.customer_id
  left join public.pickup_codes c on c.reservation_id = r.id and c.expires_at > now()
  where auth.uid() is not null
    and case
      when p_staff is true then
        p.owner_id = auth.uid()
        and p.is_verified = true
        and exists (select 1 from public.profiles up where up.id = auth.uid() and up.role in ('pharmacist', 'admin'))
      else r.customer_id = auth.uid()
    end
  order by (r.status in ('pending', 'confirmed')) desc, r.expires_at
  limit 100 $$;

-- 4. Tighten price validation, timeouts, and audit logging in create_reservation().
create or replace function public.create_reservation(p_inventory uuid, p_packs int, p_request uuid, p_price numeric) returns uuid
language plpgsql security definer
set search_path = public
set statement_timeout = '5s'
set lock_timeout = '3s'
as $$
declare
  v_id uuid;
  v_price numeric;
  v_ph uuid;
  v_reservable boolean;
  v_active int;
begin
  if auth.uid() is null then raise exception 'Sign in first'; end if;
  if p_inventory is null or p_request is null or p_price is null then
    raise exception 'Invalid reservation request';
  end if;
  if p_price = 'NaN'::numeric or p_price < 0 or p_price > 1000000 or round(p_price, 2) <> p_price then
    raise exception 'Invalid price';
  end if;
  if p_packs is null or p_packs < 1 or p_packs > 10 then raise exception 'Choose 1 to 10 packs'; end if;

  -- Serialize concurrent hold creation per user so the active-hold limit cannot be raced.
  perform pg_advisory_xact_lock(hashtext('reserve:' || auth.uid()::text));

  -- Idempotency check runs before active-hold cap so retries return the existing hold.
  select id into v_id from public.reservations where customer_id = auth.uid() and request_id = p_request;
  if v_id is not null then return v_id; end if;

  select count(*) into v_active
  from public.reservations
  where customer_id = auth.uid()
    and status in ('pending', 'confirmed')
    and expires_at > now();
  if v_active >= 5 then
    raise exception 'You can hold up to 5 active reservations at a time';
  end if;

  select p.id, p.owner_id is not null into v_ph, v_reservable
  from public.inventory i join public.pharmacies p on p.id = i.pharmacy_id
  where i.id = p_inventory and p.is_verified;
  if v_ph is null then raise exception 'Listing not found'; end if;
  if not v_reservable then raise exception 'This pharmacy is not accepting reservations'; end if;

  insert into public.reservations(customer_id, pharmacy_id, expires_at, request_id)
  values (auth.uid(), v_ph, now() + interval '10 minutes', p_request)
  on conflict (customer_id, request_id) do nothing returning id into v_id;
  if v_id is null then
    select id into v_id from public.reservations where customer_id = auth.uid() and request_id = p_request;
    return v_id;
  end if;

  update public.inventory
    set reserved_quantity = reserved_quantity + p_packs, updated_at = now()
    where id = p_inventory and quantity - reserved_quantity >= p_packs
    returning price into v_price;
  if v_price is null then raise exception 'Not enough stock'; end if;
  if v_price <> p_price then raise exception 'Price changed. Search again to see the new price'; end if;

  insert into public.reservation_items(reservation_id, inventory_id, quantity, unit_price)
  values (v_id, p_inventory, p_packs, v_price);
  update public.reservations set total_amount = v_price * p_packs where id = v_id;
  insert into public.audit_logs (actor_id, action, target_id, severity, details)
  values (auth.uid(), 'reservation_created', v_id, 'info', jsonb_build_object('pharmacy_id', v_ph, 'packs', p_packs));
  return v_id;
end $$;

-- 5. Unbiased CSPRNG pickup-code generation (rejection sampling) + full state-transition audit trail.
create or replace function public.act_on_reservation(p_id uuid, p_action text, p_code text default null) returns text
language plpgsql security definer
set search_path = public, extensions
set statement_timeout = '5s'
set lock_timeout = '3s'
as $$
declare
  r public.reservations;
  owns boolean;
  is_staff_role boolean;
  v_code text;
  v_rand bigint;
  v_try int;
begin
  if auth.uid() is null then raise exception 'Sign in first'; end if;
  if p_id is null or p_action is null or p_action not in ('cancel', 'reject', 'accept', 'complete') then
    raise exception 'Not allowed';
  end if;

  select * into r from public.reservations where id = p_id for update;
  is_staff_role := exists (select 1 from public.profiles where id = auth.uid() and role in ('pharmacist', 'admin'));
  owns := is_staff_role and exists (
    select 1 from public.pharmacies where id = r.pharmacy_id and owner_id = auth.uid() and is_verified = true
  );

  if r.id is null
     or (p_action = 'cancel' and r.customer_id <> auth.uid())
     or (p_action <> 'cancel' and not owns) then
    raise exception 'Not allowed';
  end if;
  if r.status not in ('pending', 'confirmed') or r.expires_at <= now() then
    raise exception 'This hold is no longer active';
  end if;

  if p_action = 'cancel' then
    perform public.release_hold(p_id, 'cancelled');
    insert into public.audit_logs (actor_id, action, target_id, severity, details)
    values (auth.uid(), 'reservation_cancelled', p_id, 'info', '{}'::jsonb);
  elsif p_action = 'reject' and r.status = 'pending' then
    perform public.release_hold(p_id, 'rejected');
    insert into public.audit_logs (actor_id, action, target_id, severity, details)
    values (auth.uid(), 'reservation_rejected', p_id, 'info', '{}'::jsonb);
  elsif p_action = 'accept' and r.status = 'pending' then
    update public.reservations
      set status = 'confirmed', expires_at = now() + interval '60 minutes', updated_at = now()
      where id = p_id;
    for v_try in 1..10 loop
      -- Rejection sampling over unsigned 32-bit CSPRNG output eliminates modulo bias for [0, 900000).
      loop
        v_rand := (lpad(encode(gen_random_bytes(4), 'hex'), 16, '0'))::bit(64)::bigint;
        exit when v_rand < 4294800000;
      end loop;
      v_code := (100000 + (v_rand % 900000))::text;
      begin
        insert into public.pickup_codes(reservation_id, code, expires_at)
        values (p_id, v_code, now() + interval '60 minutes');
        exit;
      exception when unique_violation then
        if v_try = 10 then raise exception 'Could not generate a pickup code. Try again'; end if;
      end;
    end loop;
    insert into public.audit_logs (actor_id, action, target_id, severity, details)
    values (auth.uid(), 'reservation_accepted', p_id, 'info', '{}'::jsonb);
  elsif p_action = 'complete' and r.status = 'confirmed' then
    if r.attempts >= 5 then return 'Too many wrong codes. This hold is locked'; end if;
    if p_code is null
       or p_code !~ '^[0-9]{6}$'
       or not exists (
         select 1 from public.pickup_codes
         where reservation_id = p_id and code = p_code and expires_at > now()
       ) then
      update public.reservations set attempts = attempts + 1 where id = p_id;
      insert into public.audit_logs (actor_id, action, target_id, severity, details)
      values (
        auth.uid(),
        case when r.attempts + 1 >= 5 then 'pickup_code_locked' else 'pickup_code_failed' end,
        p_id,
        case when r.attempts + 1 >= 5 then 'security' else 'warn' end,
        jsonb_build_object('attempt', r.attempts + 1)
      );
      return 'Wrong code';
    end if;
    perform public.release_hold(p_id, 'completed');
    insert into public.audit_logs (actor_id, action, target_id, severity, details)
    values (auth.uid(), 'reservation_completed', p_id, 'info', '{}'::jsonb);
  else
    raise exception 'Action not valid for this hold';
  end if;
  return 'ok';
end $$;

-- 6. Prevent duplicate pharmacy registration, bound expiry date, and add timeouts in apply_pharmacy().
create or replace function public.apply_pharmacy(a jsonb, p_accept boolean) returns void
language plpgsql security definer
set search_path = public
set statement_timeout = '5s'
set lock_timeout = '3s'
as $$
declare
  v_store_name text;
  v_owner_name text;
  v_phone text;
  v_address text;
  v_licence_20 text;
  v_licence_21 text;
  v_licence_valid_until date;
  v_gstin text;
  v_pharmacist_name text;
  v_pharmacist_reg text;
  v_lat float8;
  v_lng float8;
  v_document_path text;
begin
  if auth.uid() is null or p_accept is not true then
    raise exception 'Sign in and accept the terms';
  end if;
  if exists (select 1 from public.pharmacies where owner_id = auth.uid()) then
    raise exception 'You already have a registered pharmacy';
  end if;
  if a is null or jsonb_typeof(a) <> 'object' then
    raise exception 'Invalid application payload';
  end if;

  v_store_name := nullif(btrim(a->>'store_name'), '');
  v_owner_name := nullif(btrim(a->>'owner_name'), '');
  v_phone := nullif(btrim(a->>'phone'), '');
  v_address := nullif(btrim(a->>'address'), '');
  v_licence_20 := nullif(btrim(a->>'licence_20'), '');
  v_licence_21 := nullif(btrim(a->>'licence_21'), '');
  v_gstin := nullif(btrim(a->>'gstin'), '');
  v_pharmacist_name := nullif(btrim(a->>'pharmacist_name'), '');
  v_pharmacist_reg := nullif(btrim(a->>'pharmacist_reg'), '');
  v_document_path := nullif(btrim(a->>'document_path'), '');

  if v_store_name is null or char_length(v_store_name) > 120
     or v_owner_name is null or char_length(v_owner_name) > 120
     or v_phone is null or char_length(v_phone) > 24
     or v_address is null or char_length(v_address) > 300
     or v_licence_20 is null or char_length(v_licence_20) > 64
     or v_licence_21 is null or char_length(v_licence_21) > 64
     or (v_gstin is not null and char_length(v_gstin) > 20)
     or v_pharmacist_name is null or char_length(v_pharmacist_name) > 120
     or v_pharmacist_reg is null or char_length(v_pharmacist_reg) > 64 then
    raise exception 'Check the details and field lengths';
  end if;

  begin
    v_licence_valid_until := (a->>'licence_valid_until')::date;
    v_lat := (a->>'lat')::float8;
    v_lng := (a->>'lng')::float8;
  exception when invalid_text_representation or datetime_field_overflow then
    raise exception 'Check the details, location, and licence expiry date';
  end;

  if v_licence_valid_until is null
     or v_licence_valid_until <= current_date
     or v_licence_valid_until > current_date + interval '20 years' then
    raise exception 'Check the details and licence expiry date';
  end if;
  if v_lat is null or v_lng is null or v_lat = 'NaN'::float8 or v_lng = 'NaN'::float8
     or v_lat not between 6 and 38 or v_lng not between 68 and 98 then
    raise exception 'Location must be in India';
  end if;
  if v_document_path is null
     or char_length(v_document_path) > 128
     or position('..' in v_document_path) > 0
     or v_document_path !~ '^[0-9a-f-]{36}/[A-Za-z0-9._-]+$'
     or not exists (
       select 1 from storage.objects
       where bucket_id = 'licences'
         and name = v_document_path
         and (storage.foldername(name))[1] = auth.uid()::text
     ) then
    raise exception 'Upload your licence';
  end if;

  delete from public.pharmacy_applications where owner_id = auth.uid() and status = 'rejected';
  insert into public.pharmacy_applications (
    owner_id, store_name, owner_name, phone, address,
    licence_20, licence_21, licence_valid_until, gstin,
    pharmacist_name, pharmacist_reg, lat, lng, document_path,
    status, review_note, terms_version, terms_accepted_at
  ) values (
    auth.uid(), v_store_name, v_owner_name, v_phone, v_address,
    v_licence_20, v_licence_21, v_licence_valid_until, v_gstin,
    v_pharmacist_name, v_pharmacist_reg, v_lat, v_lng, v_document_path,
    'pending', null, 'v1', now()
  );
  insert into public.audit_logs (actor_id, action, target_id, severity, details)
  values (auth.uid(), 'pharmacy_application_submitted', auth.uid(), 'info', jsonb_build_object('store_name', v_store_name));
end $$;

-- 7. Security severity + timeouts on review_application(), update_my_pharmacy(), update_inventory().
create or replace function public.review_application(p_owner uuid, p_approve boolean, p_note text) returns void
language plpgsql security definer
set search_path = public, extensions
set statement_timeout = '5s'
set lock_timeout = '3s'
as $$
declare r public.pharmacy_applications;
begin
  if not public.is_admin() then raise exception 'Not allowed'; end if;
  if p_owner is null or p_approve is null then raise exception 'Choose approve or reject'; end if;
  if char_length(coalesce(p_note, '')) > 500 then raise exception 'Review note must be 500 characters or fewer'; end if;
  update public.pharmacy_applications
    set status = case when p_approve then 'approved' else 'rejected' end,
        review_note = nullif(btrim(p_note), '')
    where owner_id = p_owner and status = 'pending'
    returning * into r;
  if r.owner_id is null then raise exception 'Already reviewed'; end if;
  if p_approve then
    insert into public.pharmacies(owner_id, name, address, phone, location, is_verified)
    values (r.owner_id, r.store_name, r.address, r.phone, st_point(r.lng, r.lat)::geography, true);
    update public.profiles set role = 'pharmacist' where id = r.owner_id and role = 'customer';
  end if;
  insert into public.audit_logs (actor_id, action, target_id, severity, details)
  values (
    auth.uid(),
    case when p_approve then 'application_approved' else 'application_rejected' end,
    p_owner,
    'security',
    jsonb_build_object('store_name', r.store_name)
  );
end $$;

create or replace function public.update_my_pharmacy(
  p_phone text, p_address text, p_open time, p_close time, p_lat float8, p_lng float8
) returns void
language plpgsql security definer
set search_path = public, extensions
set statement_timeout = '5s'
set lock_timeout = '3s'
as $$
declare v_id uuid;
begin
  if auth.uid() is null then raise exception 'Sign in first'; end if;
  if not exists (select 1 from public.profiles where id = auth.uid() and role in ('pharmacist', 'admin')) then
    raise exception 'Not allowed';
  end if;
  if nullif(btrim(p_phone), '') is null or char_length(btrim(p_phone)) > 24
     or nullif(btrim(p_address), '') is null or char_length(btrim(p_address)) > 300 then
    raise exception 'Check phone and address length';
  end if;
  if (p_lat is null) <> (p_lng is null) then
    raise exception 'Provide both latitude and longitude';
  end if;
  if p_lat is not null and (
    p_lat = 'NaN'::float8 or p_lng = 'NaN'::float8
    or p_lat not between 6 and 38 or p_lng not between 68 and 98
  ) then
    raise exception 'Location must be in India';
  end if;
  update public.pharmacies
    set phone = btrim(p_phone),
        address = btrim(p_address),
        opening_time = p_open,
        closing_time = p_close,
        location = case when p_lat is null then location else st_point(p_lng, p_lat)::geography end
    where owner_id = auth.uid() and is_verified = true
    returning id into v_id;
  if v_id is null then raise exception 'Not allowed'; end if;
  insert into public.audit_logs (actor_id, action, target_id, severity, details)
  values (auth.uid(), 'pharmacy_updated', v_id, 'info', jsonb_build_object('location_changed', p_lat is not null));
end $$;

create or replace function public.update_inventory(p_medicine uuid, p_quantity int, p_price numeric) returns void
language plpgsql security definer
set search_path = public
set statement_timeout = '5s'
set lock_timeout = '3s'
as $$
declare v_ph uuid;
begin
  if auth.uid() is null then raise exception 'Sign in first'; end if;
  if not exists (select 1 from public.profiles where id = auth.uid() and role in ('pharmacist', 'admin')) then
    raise exception 'Not allowed';
  end if;
  if p_quantity is null or p_quantity < 0 or p_quantity > 100000 then
    raise exception 'Quantity must be between 0 and 100,000';
  end if;
  if p_price is null or p_price = 'NaN'::numeric or p_price < 0 or p_price > 1000000 or round(p_price, 2) <> p_price then
    raise exception 'Price must be between 0 and 1,000,000';
  end if;
  select id into v_ph from public.pharmacies where owner_id = auth.uid() and is_verified = true;
  if v_ph is null then raise exception 'Not allowed'; end if;
  insert into public.inventory(pharmacy_id, medicine_id, quantity, price, stock_checked_at)
  values (v_ph, p_medicine, p_quantity, p_price, now())
  on conflict (pharmacy_id, medicine_id)
  do update set quantity = excluded.quantity, price = excluded.price, stock_checked_at = now(), updated_at = now();
  insert into public.audit_logs (actor_id, action, target_id, severity, details)
  values (auth.uid(), 'inventory_updated', v_ph, 'info', jsonb_build_object('medicine_id', p_medicine, 'quantity', p_quantity, 'price', p_price));
end $$;

-- 8. Audit expired reservations cleanly in expire_reservations().
create or replace function public.expire_reservations() returns int
language plpgsql security definer
set search_path = public
set statement_timeout = '10s'
as $$
declare r record; n int := 0;
begin
  for r in
    select id from public.reservations
    where status in ('pending', 'confirmed') and expires_at <= now()
    for update skip locked
  loop
    perform public.release_hold(r.id, 'expired');
    insert into public.audit_logs (actor_id, action, target_id, severity, details)
    values (null, 'reservation_expired', r.id, 'info', '{}'::jsonb);
    n := n + 1;
  end loop;
  return n;
end $$;

-- Re-assert least-privilege execute grants.
revoke execute on function public.apply_pharmacy(jsonb, boolean),
  public.review_application(uuid, boolean, text),
  public.update_my_pharmacy(text, text, time, time, double precision, double precision),
  public.update_inventory(uuid, integer, numeric),
  public.create_reservation(uuid, integer, uuid, numeric),
  public.act_on_reservation(uuid, text, text),
  public.list_reservations(boolean),
  public.log_licence_view(uuid),
  public.expire_reservations()
from public, anon;
revoke execute on function public.expire_reservations() from authenticated;
grant execute on function public.nearby_pharmacies(uuid, double precision, double precision, integer, integer) to anon, authenticated;
grant execute on function public.apply_pharmacy(jsonb, boolean),
  public.review_application(uuid, boolean, text),
  public.update_my_pharmacy(text, text, time, time, double precision, double precision),
  public.update_inventory(uuid, integer, numeric),
  public.create_reservation(uuid, integer, uuid, numeric),
  public.act_on_reservation(uuid, text, text),
  public.list_reservations(boolean),
  public.log_licence_view(uuid)
to authenticated;
