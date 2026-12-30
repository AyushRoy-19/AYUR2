-- Demo listings can show stock, but a hold needs a pharmacy account to review it.
drop function public.nearby_pharmacies(uuid, double precision, double precision, integer, integer);

create function public.nearby_pharmacies(p_medicine uuid,p_lat float8,p_lng float8,p_radius int,p_packs int)
returns table(inventory_id uuid,name text,address text,distance_m float8,price numeric,available int,checked_at timestamptz,reservable boolean)
language sql stable security definer set search_path=public,extensions as $$
  select i.id,p.name,p.address,st_distance(p.location,st_point(p_lng,p_lat)::geography),
    i.price,i.quantity-i.reserved_quantity,i.stock_checked_at,p.owner_id is not null
  from inventory i join pharmacies p on p.id=i.pharmacy_id
  where i.medicine_id=p_medicine and p.is_verified and i.quantity-i.reserved_quantity>=greatest(p_packs,1)
    and st_dwithin(p.location,st_point(p_lng,p_lat)::geography,least(p_radius,10000))
  order by 4 $$;

revoke execute on function public.nearby_pharmacies(uuid, double precision, double precision, integer, integer) from public;
grant execute on function public.nearby_pharmacies(uuid, double precision, double precision, integer, integer) to anon, authenticated;

create or replace function public.create_reservation(p_inventory uuid,p_packs int,p_request uuid,p_price numeric) returns uuid
language plpgsql security definer set search_path=public as $$
declare v_id uuid; v_price numeric; v_ph uuid; v_reservable boolean;
begin
  if auth.uid() is null then raise exception 'Sign in first'; end if;
  if p_packs is null or p_packs<1 or p_packs>10 then raise exception 'Choose 1 to 10 packs'; end if;
  select p.id,p.owner_id is not null into v_ph,v_reservable
  from inventory i join pharmacies p on p.id=i.pharmacy_id
  where i.id=p_inventory and p.is_verified;
  if v_ph is null then raise exception 'Listing not found'; end if;
  if not v_reservable then raise exception 'This pharmacy is not accepting reservations'; end if;
  insert into reservations(customer_id,pharmacy_id,expires_at,request_id) values(auth.uid(),v_ph,now()+interval '10 minutes',p_request)
    on conflict(customer_id,request_id) do nothing returning id into v_id;
  if v_id is null then select id into v_id from reservations where customer_id=auth.uid() and request_id=p_request; return v_id; end if;
  update inventory set reserved_quantity=reserved_quantity+p_packs,updated_at=now()
    where id=p_inventory and quantity-reserved_quantity>=p_packs returning price into v_price;
  if v_price is null then raise exception 'Not enough stock'; end if;
  if v_price<>p_price then raise exception 'Price changed. Search again to see the new price'; end if;
  insert into reservation_items(reservation_id,inventory_id,quantity,unit_price) values(v_id,p_inventory,p_packs,v_price);
  update reservations set total_amount=v_price*p_packs where id=v_id;
  return v_id;
end $$;
