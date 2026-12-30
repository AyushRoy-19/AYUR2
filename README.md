# Ayur
## Setup
1. Create a Supabase project. In the SQL editor run `supabase/migrations/001_init.sql`, then `supabase/seed.sql`.
2. Auth > URL configuration: add `http://localhost:5173` and your Vercel URL.
3. `cp .env.example .env.local`, fill in the URL and publishable key. Never use the secret/service key here.
4. `npm install && npm run dev`
5. Make a pharmacist: sign up in the app, then run in the SQL editor:
```sql
update profiles set role='pharmacist' where id=(select id from auth.users where email='YOU@example.com');
update pharmacies set owner_id=(select id from auth.users where email='YOU@example.com') where name='Green Cross Pharmacy';
```
## To do
- [ ] Leaflet map, pharmacy detail page, separate pharmacist routes
- [ ] Supabase Realtime (currently polls every 10 s)
- [ ] 50 variants / 150 listings in seed, add-new-listing UI
- [ ] Acceptance tests from the design doc (section 11)

## Who works where
- Customer (`feature/customer`): `pages/Search`, `pages/customer`, `PharmacyCard`, `ReservationCard`
- Backend (`feature/backend`): `supabase/`, `services/`, `types.ts`
- Pharmacist (`feature/pharmacist`): `pages/pharmacist`, `InventoryTable`, map

Agree on changes to `types.ts` and `services/api.ts` together. Branch from `develop`.

## Pharmacy verification
Run `supabase/migrations/002_onboarding.sql` after 001. Make yourself admin, then review applications at `/admin`:
```sql
update profiles set role='admin' where id=(select id from auth.users where email='YOU@example.com');
```
Verification is a manual check of the licence against state drug control records. Have the terms reviewed by a lawyer before real use.
