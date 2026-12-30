-- Authorization and access-control hardening (deny-by-default, RBAC, BOLA/IDOR, mass assignment, cross-tenant isolation).

-- 1. Enforce deny-by-default table privileges in public schema.
revoke insert, update, delete, truncate on all tables in schema public from public, anon, authenticated;
revoke all on table public.profiles,
  public.pharmacies,
  public.inventory,
  public.reservations,
  public.reservation_items,
  public.pharmacy_applications,
  public.pickup_codes
from public, anon;

-- pickup_codes must never be queried directly; only security definer RPCs access it.
revoke all on table public.pickup_codes from authenticated;

-- Authenticated users may SELECT only through RLS policies below; all writes go through RPCs.
grant select on table public.profiles,
  public.pharmacies,
  public.medicines,
  public.inventory,
  public.reservations,
  public.reservation_items,
  public.pharmacy_applications
to authenticated;
grant select on table public.medicines to anon;

-- Prevent future functions created by this role from defaulting to PUBLIC/anon execute.
alter default privileges in schema public revoke execute on functions from public, anon;

-- 2. Restrict direct SELECT on pharmacies to owner or admin (stops exposing owner_id/phone via PostgREST).
--    Public search continues to work through the security definer nearby_pharmacies() RPC.
drop policy if exists public_pharmacies on public.pharmacies;
drop policy if exists own_or_admin_pharmacies on public.pharmacies;
create policy own_or_admin_pharmacies on public.pharmacies
  for select to authenticated
  using (owner_id = auth.uid() or public.is_admin());

-- Scope private table RLS policies explicitly to authenticated (not PUBLIC/anon).
drop policy if exists own_profile on public.profiles;
create policy own_profile on public.profiles
  for select to authenticated
  using (id = auth.uid());

drop policy if exists own_inventory on public.inventory;
create policy own_inventory on public.inventory
  for select to authenticated
  using (exists (
    select 1 from public.pharmacies p
    where p.id = pharmacy_id and (p.owner_id = auth.uid() or public.is_admin())
  ));

drop policy if exists own_reservations on public.reservations;
create policy own_reservations on public.reservations
  for select to authenticated
  using (
    customer_id = auth.uid()
    or exists (select 1 from public.pharmacies p where p.id = pharmacy_id and p.owner_id = auth.uid())
  );

drop policy if exists own_items on public.reservation_items;
create policy own_items on public.reservation_items
  for select to authenticated
  using (exists (select 1 from public.reservations r where r.id = reservation_id));

drop policy if exists read_application on public.pharmacy_applications;
create policy read_application on public.pharmacy_applications
  for select to authenticated
  using (owner_id = auth.uid() or public.is_admin());

-- Harden licence storage upload policy against path traversal segments.
drop policy if exists upload_licence on storage.objects;
create policy upload_licence on storage.objects
  for insert to authenticated
  with check (
    bucket_id = 'licences'
    and (storage.foldername(name))[1] = auth.uid()::text
    and position('..' in name) = 0
    and name ~ '^[0-9a-f-]{36}/[A-Za-z0-9._-]+$'
  );

-- 3. Replace jsonb_populate_record() in apply_pharmacy() with an explicit column allowlist (prevents mass assignment).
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

  if v_store_name is null
     or v_owner_name is null
     or v_phone is null
     or v_address is null
     or v_licence_20 is null
     or v_licence_21 is null
     or v_pharmacist_name is null
     or v_pharmacist_reg is null then
    raise exception 'Check the details and licence expiry date';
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
  if v_lat is null or v_lng is null or v_lat not between 6 and 38 or v_lng not between 68 and 98 then
    raise exception 'Location must be in India';
  end if;
  if v_document_path is null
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
end $$;

-- 4. Reject null inputs in review_application().
create or replace function public.review_application(p_owner uuid, p_approve boolean, p_note text) returns void
language plpgsql security definer set search_path = public, extensions as $$
declare r public.pharmacy_applications;
begin
  if not public.is_admin() then raise exception 'Not allowed'; end if;
  if p_owner is null or p_approve is null then raise exception 'Choose approve or reject'; end if;
  update public.pharmacy_applications
    set status = case when p_approve then 'approved' else 'rejected' end,
        review_note = p_note
    where owner_id = p_owner and status = 'pending'
    returning * into r;
  if r.owner_id is null then raise exception 'Already reviewed'; end if;
  if p_approve then
    insert into public.pharmacies(owner_id, name, address, phone, location, is_verified)
    values (r.owner_id, r.store_name, r.address, r.phone, st_point(r.lng, r.lat)::geography, true);
    update public.profiles set role = 'pharmacist' where id = r.owner_id and role = 'customer';
  end if;
end $$;

-- 5. Enforce RBAC + is_verified and reject half-null coordinates in update_my_pharmacy().
create or replace function public.update_my_pharmacy(
  p_phone text, p_address text, p_open time, p_close time, p_lat float8, p_lng float8
) returns void
language plpgsql security definer set search_path = public, extensions as $$
begin
  if auth.uid() is null then raise exception 'Sign in first'; end if;
  if not exists (select 1 from public.profiles where id = auth.uid() and role in ('pharmacist', 'admin')) then
    raise exception 'Not allowed';
  end if;
  if nullif(btrim(p_phone), '') is null or nullif(btrim(p_address), '') is null then
    raise exception 'Phone and address are required';
  end if;
  if (p_lat is null) <> (p_lng is null) then
    raise exception 'Provide both latitude and longitude';
  end if;
  if p_lat is not null and (p_lat not between 6 and 38 or p_lng not between 68 and 98) then
    raise exception 'Location must be in India';
  end if;
  update public.pharmacies
    set phone = btrim(p_phone),
        address = btrim(p_address),
        opening_time = p_open,
        closing_time = p_close,
        location = case when p_lat is null then location else st_point(p_lng, p_lat)::geography end
    where owner_id = auth.uid() and is_verified = true;
  if not found then raise exception 'Not allowed'; end if;
end $$;

-- 6. Enforce RBAC + is_verified in update_inventory().
create or replace function public.update_inventory(p_medicine uuid, p_quantity int, p_price numeric) returns void
language plpgsql security definer set search_path = public as $$
declare v_ph uuid;
begin
  if auth.uid() is null then raise exception 'Sign in first'; end if;
  if not exists (select 1 from public.profiles where id = auth.uid() and role in ('pharmacist', 'admin')) then
    raise exception 'Not allowed';
  end if;
  if p_quantity is null or p_quantity < 0 then
    raise exception 'Quantity must be zero or more';
  end if;
  if p_price is null or p_price < 0 then
    raise exception 'Price must be zero or more';
  end if;
  select id into v_ph from public.pharmacies where owner_id = auth.uid() and is_verified = true;
  if v_ph is null then raise exception 'Not allowed'; end if;
  insert into public.inventory(pharmacy_id, medicine_id, quantity, price, stock_checked_at)
  values (v_ph, p_medicine, p_quantity, p_price, now())
  on conflict (pharmacy_id, medicine_id)
  do update set quantity = excluded.quantity, price = excluded.price, stock_checked_at = now(), updated_at = now();
end $$;

-- 7. Close null-price bypass in create_reservation().
create or replace function public.create_reservation(p_inventory uuid, p_packs int, p_request uuid, p_price numeric) returns uuid
language plpgsql security definer set search_path = public as $$
declare v_id uuid; v_price numeric; v_ph uuid; v_reservable boolean;
begin
  if auth.uid() is null then raise exception 'Sign in first'; end if;
  if p_inventory is null or p_request is null or p_price is null then
    raise exception 'Invalid reservation request';
  end if;
  if p_packs is null or p_packs < 1 or p_packs > 10 then raise exception 'Choose 1 to 10 packs'; end if;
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

-- 8. Close null-action IDOR oracle and enforce RBAC + is_verified on staff actions in act_on_reservation().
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
    if not exists (
      select 1 from public.pickup_codes
      where reservation_id = p_id and code = p_code and expires_at > now()
    ) then
      update public.reservations set attempts = attempts + 1 where id = p_id;
      return 'Wrong code';
    end if;
    perform public.release_hold(p_id, 'completed');
  else
    raise exception 'Action not valid for this hold';
  end if;
  return 'ok';
end $$;

-- 9. Enforce auth.uid() is not null, RBAC, and is_verified on staff view in list_reservations().
create or replace function public.list_reservations(p_staff boolean)
returns table(id uuid, status text, total numeric, expires_at timestamptz, medicine text, packs int, prescription boolean, who text, code text)
language sql stable security definer set search_path = public as $$
  select r.id, r.status, r.total_amount, r.expires_at, m.name, x.quantity, m.prescription_required,
    case when p_staff is true then pr.full_name else p.name end,
    case when p_staff is true then null else c.code end
  from public.reservations r
  join public.reservation_items x on x.reservation_id = r.id
  join public.inventory i on i.id = x.inventory_id
  join public.medicines m on m.id = i.medicine_id
  join public.pharmacies p on p.id = r.pharmacy_id
  join public.profiles pr on pr.id = r.customer_id
  left join public.pickup_codes c on c.reservation_id = r.id and c.expires_at > now()
  where auth.uid() is not null
    and case
      when p_staff is true then
        p.owner_id = auth.uid()
        and p.is_verified = true
        and exists (select 1 from public.profiles up where up.id = auth.uid() and up.role in ('pharmacist', 'admin'))
      else r.customer_id = auth.uid()
    end
  order by (r.status in ('pending', 'confirmed')) desc, r.expires_at $$;

-- 10. Re-assert least-privilege execute grants for every function in public.
revoke execute on all functions in schema public from public, anon;
grant execute on function public.nearby_pharmacies(uuid, double precision, double precision, integer, integer) to anon, authenticated;
grant execute on function public.is_admin(),
  public.apply_pharmacy(jsonb, boolean),
  public.review_application(uuid, boolean, text),
  public.update_my_pharmacy(text, text, time, time, double precision, double precision),
  public.update_inventory(uuid, integer, numeric),
  public.create_reservation(uuid, integer, uuid, numeric),
  public.act_on_reservation(uuid, text, text),
  public.list_reservations(boolean)
to authenticated;
