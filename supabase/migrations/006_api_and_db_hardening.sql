-- API and Database security hardening:
-- audit logging, active hold caps, query bounds/LIMITs, text-length caps,
-- 6-digit pickup code check, and safe ON DELETE account-deletion rules.

-- 1. Immutable audit_logs table (write via security definer functions/triggers; read by admins only).
create table if not exists public.audit_logs (
  id uuid primary key default gen_random_uuid(),
  actor_id uuid,
  action text not null,
  target_id uuid,
  details jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);
create index if not exists audit_logs_created_at_idx on public.audit_logs (created_at desc);
alter table public.audit_logs enable row level security;
drop policy if exists admin_read_audit_logs on public.audit_logs;
create policy admin_read_audit_logs on public.audit_logs
  for select to authenticated
  using (public.is_admin());

revoke all on table public.audit_logs from public, anon;
revoke insert, update, delete, truncate on table public.audit_logs from authenticated;
grant select on table public.audit_logs to authenticated;

create or replace function public.log_role_change() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.role is distinct from old.role then
    insert into public.audit_logs (actor_id, action, target_id, details)
    values (
      auth.uid(),
      'profile_role_changed',
      new.id,
      jsonb_build_object('old_role', old.role, 'new_role', new.role)
    );
  end if;
  return new;
end $$;
drop trigger if exists on_profile_role_change on public.profiles;
create trigger on_profile_role_change
  after update of role on public.profiles
  for each row execute function public.log_role_change();
revoke execute on function public.log_role_change() from public, anon, authenticated;

-- 2. Safe ON DELETE rules so deleting an auth.users record doesn't fail on FK constraints.
alter table public.reservations alter column customer_id drop not null;
do $$
declare v_con text;
begin
  select c.conname into v_con
  from pg_constraint c
  join pg_attribute a on a.attrelid = c.conrelid and a.attnum = any(c.conkey)
  where c.conrelid = 'public.pharmacy_applications'::regclass and c.contype = 'f' and a.attname = 'owner_id';
  if v_con is not null then
    execute format('alter table public.pharmacy_applications drop constraint %I', v_con);
  end if;
  alter table public.pharmacy_applications
    add constraint pharmacy_applications_owner_id_fkey
    foreign key (owner_id) references public.profiles(id) on delete cascade;

  v_con := null;
  select c.conname into v_con
  from pg_constraint c
  join pg_attribute a on a.attrelid = c.conrelid and a.attnum = any(c.conkey)
  where c.conrelid = 'public.pharmacies'::regclass and c.contype = 'f' and a.attname = 'owner_id';
  if v_con is not null then
    execute format('alter table public.pharmacies drop constraint %I', v_con);
  end if;
  alter table public.pharmacies
    add constraint pharmacies_owner_id_fkey
    foreign key (owner_id) references public.profiles(id) on delete set null;

  v_con := null;
  select c.conname into v_con
  from pg_constraint c
  join pg_attribute a on a.attrelid = c.conrelid and a.attnum = any(c.conkey)
  where c.conrelid = 'public.reservations'::regclass and c.contype = 'f' and a.attname = 'customer_id';
  if v_con is not null then
    execute format('alter table public.reservations drop constraint %I', v_con);
  end if;
  alter table public.reservations
    add constraint reservations_customer_id_fkey
    foreign key (customer_id) references public.profiles(id) on delete set null;
end $$;

-- 3. Bound nearby_pharmacies() inputs (reject NaN/out-of-range coords) and cap returned rows.
create or replace function public.nearby_pharmacies(p_medicine uuid, p_lat float8, p_lng float8, p_radius int, p_packs int)
returns table(inventory_id uuid, name text, address text, distance_m float8, price numeric, available int, checked_at timestamptz, reservable boolean)
language sql stable security definer set search_path = public, extensions as $$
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

-- 4. Cap list_reservations() result size and survive deleted customer profiles cleanly.
create or replace function public.list_reservations(p_staff boolean)
returns table(id uuid, status text, total numeric, expires_at timestamptz, medicine text, packs int, prescription boolean, who text, code text)
language sql stable security definer set search_path = public as $$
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

-- 5. Add active hold cap (prevents hold-hoarding DoS) using per-user advisory lock in create_reservation().
create or replace function public.create_reservation(p_inventory uuid, p_packs int, p_request uuid, p_price numeric) returns uuid
language plpgsql security definer set search_path = public as $$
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
  return v_id;
end $$;

-- 6. Enforce 6-digit pickup code format & audit reservation state changes in act_on_reservation().
create or replace function public.act_on_reservation(p_id uuid, p_action text, p_code text default null) returns text
language plpgsql security definer set search_path = public, extensions as $$
declare
  r public.reservations;
  owns boolean;
  is_staff_role boolean;
  v_code text;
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
  elsif p_action = 'reject' and r.status = 'pending' then
    perform public.release_hold(p_id, 'rejected');
  elsif p_action = 'accept' and r.status = 'pending' then
    update public.reservations
      set status = 'confirmed', expires_at = now() + interval '60 minutes', updated_at = now()
      where id = p_id;
    for v_try in 1..5 loop
      v_code := (100000 + (('x' || encode(gen_random_bytes(4), 'hex'))::bit(32)::bigint % 900000))::text;
      begin
        insert into public.pickup_codes(reservation_id, code, expires_at)
        values (p_id, v_code, now() + interval '60 minutes');
        exit;
      exception when unique_violation then
        if v_try = 5 then raise exception 'Could not generate a pickup code. Try again'; end if;
      end;
    end loop;
  elsif p_action = 'complete' and r.status = 'confirmed' then
    if r.attempts >= 5 then return 'Too many wrong codes. This hold is locked'; end if;
    if p_code is null
       or p_code !~ '^[0-9]{6}$'
       or not exists (
         select 1 from public.pickup_codes
         where reservation_id = p_id and code = p_code and expires_at > now()
       ) then
      update public.reservations set attempts = attempts + 1 where id = p_id;
      insert into public.audit_logs (actor_id, action, target_id, details)
      values (auth.uid(), 'pickup_code_failed', p_id, jsonb_build_object('attempt', r.attempts + 1));
      return 'Wrong code';
    end if;
    perform public.release_hold(p_id, 'completed');
  else
    raise exception 'Action not valid for this hold';
  end if;
  return 'ok';
end $$;

-- 7. Add max string-length limits in apply_pharmacy().
create or replace function public.apply_pharmacy(a jsonb, p_accept boolean) returns void
language plpgsql security definer set search_path = public as $$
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

  if v_licence_valid_until is null or v_licence_valid_until <= current_date then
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
  insert into public.audit_logs (actor_id, action, target_id, details)
  values (auth.uid(), 'pharmacy_application_submitted', auth.uid(), jsonb_build_object('store_name', v_store_name));
end $$;

-- 8. Max note length + audit log in review_application().
create or replace function public.review_application(p_owner uuid, p_approve boolean, p_note text) returns void
language plpgsql security definer set search_path = public, extensions as $$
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
  insert into public.audit_logs (actor_id, action, target_id, details)
  values (
    auth.uid(),
    case when p_approve then 'application_approved' else 'application_rejected' end,
    p_owner,
    jsonb_build_object('store_name', r.store_name)
  );
end $$;

-- 9. Max lengths, NaN check, and audit log in update_my_pharmacy().
create or replace function public.update_my_pharmacy(
  p_phone text, p_address text, p_open time, p_close time, p_lat float8, p_lng float8
) returns void
language plpgsql security definer set search_path = public, extensions as $$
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
  insert into public.audit_logs (actor_id, action, target_id, details)
  values (auth.uid(), 'pharmacy_updated', v_id, jsonb_build_object('location_changed', p_lat is not null));
end $$;

-- 10. Upper bounds + audit log in update_inventory().
create or replace function public.update_inventory(p_medicine uuid, p_quantity int, p_price numeric) returns void
language plpgsql security definer set search_path = public as $$
declare v_ph uuid;
begin
  if auth.uid() is null then raise exception 'Sign in first'; end if;
  if not exists (select 1 from public.profiles where id = auth.uid() and role in ('pharmacist', 'admin')) then
    raise exception 'Not allowed';
  end if;
  if p_quantity is null or p_quantity < 0 or p_quantity > 100000 then
    raise exception 'Quantity must be between 0 and 100,000';
  end if;
  if p_price is null or p_price < 0 or p_price > 1000000 then
    raise exception 'Price must be between 0 and 1,000,000';
  end if;
  select id into v_ph from public.pharmacies where owner_id = auth.uid() and is_verified = true;
  if v_ph is null then raise exception 'Not allowed'; end if;
  insert into public.inventory(pharmacy_id, medicine_id, quantity, price, stock_checked_at)
  values (v_ph, p_medicine, p_quantity, p_price, now())
  on conflict (pharmacy_id, medicine_id)
  do update set quantity = excluded.quantity, price = excluded.price, stock_checked_at = now(), updated_at = now();
  insert into public.audit_logs (actor_id, action, target_id, details)
  values (auth.uid(), 'inventory_updated', v_ph, jsonb_build_object('medicine_id', p_medicine, 'quantity', p_quantity, 'price', p_price));
end $$;

-- Re-assert least-privilege execute grants.
revoke execute on function public.apply_pharmacy(jsonb, boolean),
  public.review_application(uuid, boolean, text),
  public.update_my_pharmacy(text, text, time, time, double precision, double precision),
  public.update_inventory(uuid, integer, numeric),
  public.create_reservation(uuid, integer, uuid, numeric),
  public.act_on_reservation(uuid, text, text),
  public.list_reservations(boolean)
from public, anon;
grant execute on function public.nearby_pharmacies(uuid, double precision, double precision, integer, integer) to anon, authenticated;
grant execute on function public.apply_pharmacy(jsonb, boolean),
  public.review_application(uuid, boolean, text),
  public.update_my_pharmacy(text, text, time, time, double precision, double precision),
  public.update_inventory(uuid, integer, numeric),
  public.create_reservation(uuid, integer, uuid, numeric),
  public.act_on_reservation(uuid, text, text),
  public.list_reservations(boolean)
to authenticated;
