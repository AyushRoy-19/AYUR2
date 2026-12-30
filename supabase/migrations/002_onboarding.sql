create table pharmacy_applications(owner_id uuid primary key references profiles, store_name text not null, owner_name text not null, phone text not null,
 address text not null, licence_20 text not null, licence_21 text not null, licence_valid_until date not null, gstin text, pharmacist_name text not null, pharmacist_reg text not null,
 lat float8 not null check(lat between 6 and 38), lng float8 not null check(lng between 68 and 98), document_path text not null,
 status text not null default 'pending' check(status in('pending','approved','rejected')), review_note text, terms_version text not null, terms_accepted_at timestamptz not null default now());
create function is_admin() returns boolean language sql stable security definer set search_path=public as $$ select exists(select 1 from profiles where id=auth.uid() and role='admin') $$;
alter table pharmacy_applications enable row level security;
create policy read_application on pharmacy_applications for select using(owner_id=auth.uid() or is_admin());

insert into storage.buckets(id,name,public,file_size_limit,allowed_mime_types) values('licences','licences',false,5242880,array['application/pdf','image/jpeg','image/png']);
create policy upload_licence on storage.objects for insert to authenticated with check(bucket_id='licences' and (storage.foldername(name))[1]=auth.uid()::text);
create policy read_licence on storage.objects for select to authenticated using(bucket_id='licences' and ((storage.foldername(name))[1]=auth.uid()::text or public.is_admin()));

create function apply_pharmacy(a jsonb,p_accept boolean) returns void language plpgsql security definer set search_path=public as $$
declare r pharmacy_applications;
begin
 if auth.uid() is null or p_accept is not true then raise exception 'Sign in and accept the terms'; end if;
 r := jsonb_populate_record(null::pharmacy_applications,a);
 r.owner_id:=auth.uid(); r.status:='pending'; r.review_note:=null; r.terms_version:='v1'; r.terms_accepted_at:=now();
 if concat_ws('',r.store_name,r.owner_name,r.phone,r.address,r.licence_20,r.licence_21) = '' or r.licence_valid_until<=current_date then raise exception 'Check the details and licence expiry date'; end if;
 if not exists(select 1 from storage.objects where bucket_id='licences' and name=r.document_path and (storage.foldername(name))[1]=auth.uid()::text) then raise exception 'Upload your licence'; end if;
 delete from pharmacy_applications where owner_id=auth.uid() and status='rejected';
 insert into pharmacy_applications select r.*;
end $$;

create function review_application(p_owner uuid,p_approve boolean,p_note text) returns void language plpgsql security definer set search_path=public,extensions as $$
declare r pharmacy_applications;
begin
 if not is_admin() then raise exception 'Not allowed'; end if;
 update pharmacy_applications set status=case when p_approve then 'approved' else 'rejected' end, review_note=p_note where owner_id=p_owner and status='pending' returning * into r;
 if r.owner_id is null then raise exception 'Already reviewed'; end if;
 if p_approve then
  insert into pharmacies(owner_id,name,address,phone,location,is_verified) values(r.owner_id,r.store_name,r.address,r.phone,st_point(r.lng,r.lat)::geography,true);
  update profiles set role='pharmacist' where id=r.owner_id and role='customer';
 end if;
end $$;

create function update_my_pharmacy(p_phone text,p_address text,p_open time,p_close time,p_lat float8,p_lng float8) returns void language plpgsql security definer set search_path=public,extensions as $$
begin
 if p_lat not between 6 and 38 or p_lng not between 68 and 98 then raise exception 'Location must be in India'; end if;
 update pharmacies set phone=p_phone,address=p_address,opening_time=p_open,closing_time=p_close,
  location=case when p_lat is null then location else st_point(p_lng,p_lat)::geography end where owner_id=auth.uid();
 if not found then raise exception 'Not allowed'; end if;
end $$;
revoke execute on function apply_pharmacy, review_application, update_my_pharmacy from public, anon;
grant execute on function apply_pharmacy, review_application, update_my_pharmacy to authenticated;
