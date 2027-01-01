<img width="1870" height="980" alt="image" src="https://github.com/user-attachments/assets/452d3af1-3e29-4c39-bc70-5f33f34def8e" />

# Ayur

Find a medicine nearby and have it set aside before you travel.

## The problem
People often visit several pharmacies to find one medicine. They can't tell which store has it, what it costs or whether it will still be there when they arrive. This is harder for someone who is unwell or caring for a patient.

Small pharmacies, meanwhile, have no simple way to share their stock and handle holds.

## Our solution
Ayur is a web app that connects customers with nearby pharmacies.

**Customers can**
- Search for a medicine by area or current location
- Find mapped pharmacies near a location and compare distance, price and stock freshness at participating AYUR pharmacies
- Reserve packs and get a pickup code once the pharmacy accepts

**Pharmacies can**
- Apply for verification with their drug licence details
- Accept or reject requests and verify pickup codes
- Update stock, prices and store location

**Admins can**
- Review licence documents and approve or reject pharmacies

## How a reservation works
1. The customer requests a hold, and those packs are set aside.
2. The pharmacy has 10 minutes to respond.
3. Once accepted, the customer has 60 minutes to collect.
4. The pharmacist enters the pickup code, and stock is updated.

Cancelled, rejected and expired holds return the packs to stock.

## Trust and safety
- Database functions stop two customers from holding the same packs
- Row-level security limits who can read each record
- Pharmacies must accept terms banning fake, "first copy" and expired medicines
- Each new pharmacy application is reviewed manually

## Tech stack
React, TypeScript, Vite, Tailwind CSS and Supabase (Auth, Storage, PostgreSQL, PostGIS)

## Project structure

| Path | Contents |
| --- | --- |
| `src/main.tsx`, `src/App.tsx` | React entry point, application layout and routes |
| `src/features/search/` | Medicine catalog and nearby pharmacy search |
| `src/features/reservations/` | Customer holds and pharmacy requests |
| `src/features/pharmacy/` | Pharmacy registration, dashboard and inventory |
| `src/features/auth/`, `src/features/admin/` | Sign-in, session state and pharmacy application review |
| `src/components/`, `src/lib/` | Shared UI and Supabase client |
| `supabase/migrations/`, `supabase/seed.sql` | Database setup and starter medicine records |
| `public/places/india/` | Search index for 549,063 Indian cities, towns, villages and other populated places |
| `public/medicines/india/` | Search index for 245,894 products in the India medicines catalog |
| `public/pharmacies/` | Snapshot of 8,427 mapped pharmacy locations in India from OpenStreetMap |

The location index uses [GeoNames](https://www.geonames.org/export/) data under [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). The index includes coordinates and available district and state names. Pharmacy availability depends on the inventory in Supabase.

To refresh the index, download `IN.zip`, `admin1CodesASCII.txt` and `admin2Codes.txt` from the [GeoNames dumps](https://download.geonames.org/export/dump/) into one folder, then run `python scripts/import-india-places.py PATH_TO_DOWNLOADS`.

The medicine index uses Shudhanshu Singh’s [A-Z Medicine Dataset of India](https://www.kaggle.com/datasets/shudhanshusingh/az-medicine-dataset-of-india), version 1 from November 2022, under [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/). To rebuild it, download the version 1 ZIP and run `python scripts/import-india-medicines.py PATH_TO_ZIP`. Catalog suggestions show the product name and any manufacturer or pack information from that snapshot. Only products linked to the AYUR database can return pharmacy stock or be reserved.

Nearby pharmacy locations use [OpenStreetMap contributor data](https://www.openstreetmap.org/copyright) under ODbL 1.0. The browser filters the bundled snapshot by straight-line distance from the selected location. Directions open in Google Maps, and each listing links to its original OpenStreetMap entry. The directory is independent of AYUR stock and reservations.

To refresh the directory, run the query in `public/pharmacies/india.overpassql` with Overpass, save the complete JSON response, then run `python scripts/import-india-pharmacies.py PATH_TO_JSON`.

## Run locally
The repository includes public demo configuration in `.env.local`. Run `npm ci` and `npm run dev` to use it, or follow the steps below to use your own project.

For an existing Supabase project set up with migrations 001 and 002, apply `003_reservable_pharmacies.sql` before deploying the updated frontend so search can identify pharmacies that accept reservations.

1. Create a Supabase project.
2. In the SQL Editor, run the scripts in `supabase/migrations` in numeric order, then run `supabase/seed.sql`.
3. Copy `.env.example` to `.env.development.local` and add your Project URL and publishable key. Vite loads this Git-ignored override for local development.
4. Run `npm ci`, then `npm run dev`.
5. Sign up, then make your account an admin:

```sql
update profiles set role='admin'
where id=(select id from auth.users where email='YOU@example.com');
```

Applications are reviewed at `/admin`.

### Hackathon demo

Run `npm run dev` and open [the hackathon demo](http://localhost:5173/?demo=1). The Medicine and Area fields start blank. Choose Paracetamol 500 mg, Cetirizine, or Pantoprazole, then select any area from the suggestions or use your current location. Change the pack count to see the results update. Pharmacy names, prices, distances, and stock are simulated.

The demo uses sample inventory in the browser. It requires no sign-in, creates no reservations, and leaves Supabase pharmacy and inventory data untouched. Select **Exit demo** to return to live search.

### Publish searchable pharmacy stock

1. Have a real pharmacy register through **For pharmacies**, then review and approve its application in `/admin`.
2. Sign in as the pharmacy owner. In **Inventory**, select the exact medicine and pack, enter the number of packs on the shelf and the price per pack, and save. Update the shelf count when stock changes.
3. Search as a customer for the same medicine, strength and pack near the pharmacy. AYUR subtracts held packs and shows a pharmacy when it has enough remaining for the requested quantity.

The India medicines catalog provides suggestions. A catalog-only product needs an AYUR medicine record before a pharmacy can publish inventory for it. OpenStreetMap provides pharmacy locations. Only pharmacy-reported inventory is displayed as stock.

## Google sign-in

Google sign-in uses the Google provider in Supabase Auth. Set it up once for the Supabase project used by your deployment.

1. In Google Auth Platform, configure the consent screen and create an OAuth client of type **Web application**. Add the AYUR origins you use, such as `http://127.0.0.1:5173` and your production origin.
2. In the Google client’s **Authorized redirect URIs**, add the **Callback URL** shown under the Google provider in the Supabase dashboard. For the bundled demo project, it is `https://volecyanamxvtchgvron.supabase.co/auth/v1/callback`.
3. In Supabase **Authentication → Providers → Google**, enable the provider and enter the OAuth client ID and secret. Store the client secret in Supabase.
4. In Supabase **Authentication → URL Configuration**, set the **Site URL** to your production origin and add each app callback you use to **Redirect URLs**. For local development use `http://127.0.0.1:5173/auth/callback` or `http://localhost:5173/auth/callback`. For production use your deployed origin plus `/auth/callback`.
5. Open AYUR’s sign-in or sign-up page and select **Continue with Google**. If the Google OAuth app is in testing mode, use an account added to its test users.

See [Supabase’s Google sign-in setup](https://supabase.com/docs/guides/auth/social-sign-in/auth-google) and [redirect URL configuration](https://supabase.com/docs/guides/auth/redirect-urls).

## Current limitations
- OpenStreetMap coverage and addresses vary by location. Check stock and hours with the pharmacy before visiting.
- Reservations require an approved pharmacy account that has published stock in AYUR.
- No payments or delivery
- Stock is only as accurate as the pharmacy's last update
- Licence expiry isn't rechecked after approval

## Planned
Search results map, pharmacy detail page, live updates and automated tests.

---
Built by Ankan Paul, Ayush Roy, and Junaid Khan
