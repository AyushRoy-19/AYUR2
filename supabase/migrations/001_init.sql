create extension if not exists postgis with schema extensions;
create extension if not exists pgcrypto with schema extensions;
create extension if not exists pg_cron;

create table profiles(id uuid primary key references auth.users on delete cascade, full_name text not null default '', phone text,
  role text not null default 'customer' check (role in ('customer','pharmacist','admin')), created_at timestamptz default now());
create table pharmacies(id uuid primary key default gen_random_uuid(), owner_id uuid unique references profiles, name text not null, address text, phone text,
  location extensions.geography(point,4326) not null, opening_time time default '08:00', closing_time time default '22:00', is_verified boolean not null default false, created_at timestamptz default now());
create table medicines(id uuid primary key default gen_random_uuid(), name text not null, generic_name text, manufacturer text, category text, strength text,
  dosage_form text, pack_size text, prescription_required boolean not null default false, created_at timestamptz default now());
create table inventory(id uuid primary key default gen_random_uuid(), pharmacy_id uuid not null references pharmacies, medicine_id uuid not null references medicines,
  quantity int not null, reserved_quantity int not null default 0, price numeric(10,2) not null check (price>=0), stock_checked_at timestamptz, updated_at timestamptz default now(), created_at timestamptz default now(),
  unique(pharmacy_id,medicine_id), check (reserved_quantity>=0 and reserved_quantity<=quantity));
create table reservations(id uuid primary key default gen_random_uuid(), customer_id uuid not null references profiles, pharmacy_id uuid not null references pharmacies,
  status text not null default 'pending' check (status in ('pending','confirmed','completed','rejected','cancelled','expired')),
  total_amount numeric(10,2) not null default 0, expires_at timestamptz not null, request_id uuid not null, attempts int not null default 0, updated_at timestamptz default now(), created_at timestamptz default now(), unique(customer_id,request_id));
create table reservation_items(id uuid primary key default gen_random_uuid(), reservation_id uuid not null references reservations, inventory_id uuid not null references inventory,
  quantity int not null check (quantity>0), unit_price numeric(10,2) not null, created_at timestamptz default now(), unique(reservation_id,inventory_id));
create table pickup_codes(id uuid primary key default gen_random_uuid(), reservation_id uuid not null unique references reservations, code text not null unique, expires_at timestamptz not null, created_at timestamptz default now());
create index on pharmacies using gist(location);
create index on inventory(medicine_id);
create index on reservations(customer_id);
create index on reservations(pharmacy_id,status);
create index on reservations(expires_at) where status in ('pending','confirmed');

create function new_user() returns trigger language plpgsql security definer set search_path=public as $$
begin insert into profiles(id,full_name) values(new.id,coalesce(new.raw_user_meta_data->>'full_name','')); return new; end $$;
create trigger on_signup after insert on auth.users for each row execute function new_user();

-- RLS: reads are limited; there are no write policies, so every write goes through a function.
alter table profiles enable row level security;
alter table pharmacies enable row level security;
alter table medicines enable row level security;
alter table inventory enable row level security;
alter table reservations enable row level security;
alter table reservation_items enable row level security;
alter table pickup_codes enable row level security;
create policy own_profile on profiles for select using (id=auth.uid());
create policy public_pharmacies on pharmacies for select using (is_verified or owner_id=auth.uid());
create policy public_medicines on medicines for select using (true);
create policy own_inventory on inventory for select using (exists(select 1 from pharmacies p where p.id=pharmacy_id and p.owner_id=auth.uid()));
create policy own_reservations on reservations for select using (customer_id=auth.uid() or exists(select 1 from pharmacies p where p.id=pharmacy_id and p.owner_id=auth.uid()));
create policy own_items on reservation_items for select using (exists(select 1 from reservations r where r.id=reservation_id));

create function nearby_pharmacies(p_medicine uuid,p_lat float8,p_lng float8,p_radius int,p_packs int)
returns table(inventory_id uuid,name text,address text,distance_m float8,price numeric,available int,checked_at timestamptz)
language sql stable security definer set search_path=public,extensions as $$
  select i.id,p.name,p.address,st_distance(p.location,st_point(p_lng,p_lat)::geography),i.price,i.quantity-i.reserved_quantity,i.stock_checked_at
  from inventory i join pharmacies p on p.id=i.pharmacy_id
  where i.medicine_id=p_medicine and p.is_verified and i.quantity-i.reserved_quantity>=greatest(p_packs,1)
    and st_dwithin(p.location,st_point(p_lng,p_lat)::geography,least(p_radius,10000))
  order by 4 $$;

create function release_hold(p_id uuid,p_status text) returns void language plpgsql security definer set search_path=public as $$
begin
  update inventory i set reserved_quantity=i.reserved_quantity-x.quantity,
    quantity=i.quantity-case when p_status='completed' then x.quantity else 0 end, updated_at=now()
  from reservation_items x where x.reservation_id=p_id and i.id=x.inventory_id;
  update reservations set status=p_status,updated_at=now() where id=p_id;
  delete from pickup_codes where reservation_id=p_id;
end $$;

create function create_reservation(p_inventory uuid,p_packs int,p_request uuid,p_price numeric) returns uuid
language plpgsql security definer set search_path=public as $$
declare v_id uuid; v_price numeric; v_ph uuid;
begin
  if auth.uid() is null then raise exception 'Sign in first'; end if;
  if p_packs is null or p_packs<1 or p_packs>10 then raise exception 'Choose 1 to 10 packs'; end if;
  select pharmacy_id into v_ph from inventory i join pharmacies p on p.id=i.pharmacy_id where i.id=p_inventory and p.is_verified;
  if v_ph is null then raise exception 'Listing not found'; end if;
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

create function act_on_reservation(p_id uuid,p_action text,p_code text default null) returns text
language plpgsql security definer set search_path=public,extensions as $$
declare r reservations; owns boolean;
begin
  select * into r from reservations where id=p_id for update;
  owns := exists(select 1 from pharmacies where id=r.pharmacy_id and owner_id=auth.uid());
  if auth.uid() is null or r.id is null or (p_action='cancel' and r.customer_id<>auth.uid()) or (p_action<>'cancel' and not owns) then raise exception 'Not allowed'; end if;
  if r.status not in ('pending','confirmed') or r.expires_at<=now() then raise exception 'This hold is no longer active'; end if;
  if p_action='cancel' then perform release_hold(p_id,'cancelled');
  elsif p_action='reject' and r.status='pending' then perform release_hold(p_id,'rejected');
  elsif p_action='accept' and r.status='pending' then
    update reservations set status='confirmed',expires_at=now()+interval '60 minutes',updated_at=now() where id=p_id;
    insert into pickup_codes(reservation_id,code,expires_at) values(p_id,
      (100000+(('x'||encode(gen_random_bytes(4),'hex'))::bit(32)::bigint % 900000))::text, now()+interval '60 minutes');
  elsif p_action='complete' and r.status='confirmed' then
    if r.attempts>=5 then return 'Too many wrong codes. This hold is locked'; end if;
    if not exists(select 1 from pickup_codes where reservation_id=p_id and code=p_code) then
      update reservations set attempts=attempts+1 where id=p_id; return 'Wrong code'; end if;
    perform release_hold(p_id,'completed');
  else raise exception 'Action not valid for this hold'; end if;
  return 'ok';
end $$;

create function list_reservations(p_staff boolean)
returns table(id uuid,status text,total numeric,expires_at timestamptz,medicine text,packs int,prescription boolean,who text,code text)
language sql stable security definer set search_path=public as $$
  select r.id,r.status,r.total_amount,r.expires_at,m.name,x.quantity,m.prescription_required,
    case when p_staff then pr.full_name else p.name end, case when p_staff then null else c.code end
  from reservations r join reservation_items x on x.reservation_id=r.id join inventory i on i.id=x.inventory_id
  join medicines m on m.id=i.medicine_id join pharmacies p on p.id=r.pharmacy_id join profiles pr on pr.id=r.customer_id
  left join pickup_codes c on c.reservation_id=r.id and c.expires_at>now()
  where case when p_staff then p.owner_id=auth.uid() else r.customer_id=auth.uid() end
  order by (r.status in ('pending','confirmed')) desc, r.expires_at $$;

create function update_inventory(p_medicine uuid,p_quantity int,p_price numeric) returns void
language plpgsql security definer set search_path=public as $$
declare v_ph uuid;
begin
  select id into v_ph from pharmacies where owner_id=auth.uid();
  if v_ph is null then raise exception 'Not allowed'; end if;
  insert into inventory(pharmacy_id,medicine_id,quantity,price,stock_checked_at) values(v_ph,p_medicine,p_quantity,p_price,now())
  on conflict(pharmacy_id,medicine_id) do update set quantity=excluded.quantity,price=excluded.price,stock_checked_at=now(),updated_at=now();
end $$;

create function expire_reservations() returns int language plpgsql security definer set search_path=public as $$
declare r record; n int:=0;
begin
  for r in select id from reservations where status in ('pending','confirmed') and expires_at<=now() for update skip locked loop
    perform release_hold(r.id,'expired'); n:=n+1; end loop;
  return n;
end $$;

revoke execute on all functions in schema public from public, anon, authenticated;
grant execute on function nearby_pharmacies to anon, authenticated;
grant execute on function create_reservation, act_on_reservation, list_reservations, update_inventory to authenticated;
select cron.schedule('expire-holds','* * * * *','select public.expire_reservations()');
