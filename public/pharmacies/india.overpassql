[out:json][timeout:90];
area["ISO3166-1"="IN"]["admin_level"="2"]->.india;
(
  nwr["amenity"="pharmacy"](6,67,38,98);
  nwr["healthcare"="pharmacy"](6,67,38,98);
)->.pharmacies;
nwr.pharmacies(area.india);
out center;
