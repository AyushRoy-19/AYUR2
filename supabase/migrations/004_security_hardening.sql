-- Security hardening for existing RPCs and helper grants.

-- 1. Restrict is_admin() execution to authenticated callers only.
revoke execute on function public.is_admin() from public, anon;
grant execute on function public.is_admin() to authenticated;

-- 2. Fix apply_pharmacy() validation so blank strings cannot bypass required fields.
create or replace function public.apply_pharmacy(a jsonb, p_accept boolean) returns void
language plpgsql security definer set search_path = public as $$
declare r public.pharmacy_applications;
begin
  if auth.uid() is null or p_accept is not true then
    raise exception 'Sign in and accept the terms';
  end if;
  r := jsonb_populate_record(null::public.pharmacy_applications, a);
  r.owner_id := auth.uid();
  r.status := 'pending';
  r.review_note := null;
  r.terms_version := 'v1';
  r.terms_accepted_at := now();
  if nullif(btrim(r.store_name), '') is null
     or nullif(btrim(r.owner_name), '') is null
     or nullif(btrim(r.phone), '') is null
     or nullif(btrim(r.address), '') is null
     or nullif(btrim(r.licence_20), '') is null
     or nullif(btrim(r.licence_21), '') is null
     or nullif(btrim(r.pharmacist_name), '') is null
     or nullif(btrim(r.pharmacist_reg), '') is null
     or r.licence_valid_until is null
     or r.licence_valid_until <= current_date then
    raise exception 'Check the details and licence expiry date';
  end if;
  if nullif(btrim(r.document_path), '') is null
     or not exists (
       select 1 from storage.objects
       where bucket_id = 'licences'
         and name = r.document_path
         and (storage.foldername(name))[1] = auth.uid()::text
     ) then
    raise exception 'Upload your licence';
  end if;
  delete from public.pharmacy_applications where owner_id = auth.uid() and status = 'rejected';
  insert into public.pharmacy_applications select r.*;
end $$;

-- 3. Harden act_on_reservation(): retry rare pickup-code collisions and explicitly check pickup_codes.expires_at.
create or replace function public.act_on_reservation(p_id uuid, p_action text, p_code text default null) returns text
language plpgsql security definer set search_path = public, extensions as $$
declare
  r public.reservations;
  owns boolean;
  v_code text;
  v_try int;
begin
  select * into r from public.reservations where id = p_id for update;
  owns := exists(select 1 from public.pharmacies where id = r.pharmacy_id and owner_id = auth.uid());
  if auth.uid() is null
     or r.id is null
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

-- 4. Explicit input validation in update_inventory().
create or replace function public.update_inventory(p_medicine uuid, p_quantity int, p_price numeric) returns void
language plpgsql security definer set search_path = public as $$
declare v_ph uuid;
begin
  if p_quantity is null or p_quantity < 0 then
    raise exception 'Quantity must be zero or more';
  end if;
  if p_price is null or p_price < 0 then
    raise exception 'Price must be zero or more';
  end if;
  select id into v_ph from public.pharmacies where owner_id = auth.uid();
  if v_ph is null then raise exception 'Not allowed'; end if;
  insert into public.inventory(pharmacy_id, medicine_id, quantity, price, stock_checked_at)
  values (v_ph, p_medicine, p_quantity, p_price, now())
  on conflict (pharmacy_id, medicine_id)
  do update set quantity = excluded.quantity, price = excluded.price, stock_checked_at = now(), updated_at = now();
end $$;

-- Keep least-privilege execute grants explicit.
revoke execute on function public.apply_pharmacy(jsonb, boolean),
  public.act_on_reservation(uuid, text, text),
  public.update_inventory(uuid, int, numeric)
from public, anon;
grant execute on function public.apply_pharmacy(jsonb, boolean),
  public.act_on_reservation(uuid, text, text),
  public.update_inventory(uuid, int, numeric)
to authenticated;

-- Optional follow-up once email confirmation and MFA (TOTP) are enabled in the Supabase Dashboard:
--   In is_admin() / review_application(): require coalesce(auth.jwt()->>'aal', 'aal1') = 'aal2'
--   In apply_pharmacy() / create_reservation(): require exists(select 1 from auth.users where id = auth.uid() and email_confirmed_at is not null)
