insert into medicines(name,generic_name,strength,dosage_form,pack_size,prescription_required) values
('Paracetamol 650','paracetamol','650 mg','tablet','15 tablets',false),('Paracetamol 500','paracetamol','500 mg','tablet','10 tablets',false),
('Cetirizine','cetirizine','10 mg','tablet','10 tablets',false),('Pantoprazole','pantoprazole','40 mg','tablet','15 tablets',false),
('Metformin','metformin','500 mg','tablet','20 tablets',true),('Amoxicillin','amoxicillin','500 mg','capsule','10 capsules',true);
insert into pharmacies(name,address,location,is_verified)
select n||' Pharmacy', (array['Baguiati','Salt Lake','New Town','Dum Dum'])[1+(k-1)%4],
  extensions.st_point((array[88.427,88.417,88.465,88.415])[1+(k-1)%4]+(k%3)*0.003,(array[22.613,22.586,22.592,22.622])[1+(k-1)%4]+(k%2)*0.003)::extensions.geography,true
from unnest(array['Green Cross','Sanjeevani','City Care','Lifeline','Nirmal','Sunrise','Arogya','New Leaf','Metro Health','Seva']) with ordinality t(n,k);
insert into inventory(pharmacy_id,medicine_id,quantity,price,stock_checked_at)
select p.id,m.id,case when p.name='Green Cross Pharmacy' then 10 else 3+floor(random()*18)::int end,20+floor(random()*80),now()-random()*interval '7 hours'
from pharmacies p cross join medicines m;
