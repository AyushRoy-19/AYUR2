# Ayur

Find a medicine nearby and have it set aside before you travel.

## The problem
People often visit several pharmacies to find one medicine. They can't tell which store has it, what it costs or whether it will still be there when they arrive. This is harder for someone who is unwell or caring for a patient.

Small pharmacies, meanwhile, have no simple way to share their stock and handle holds.

## Our solution
Ayur is a web app that connects customers with nearby pharmacies.

**Customers can**
- Search for a medicine by area or current location
- Compare distance, price and when stock was last checked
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

## Run locally
1. Create a Supabase project.
2. In the SQL Editor, run `001_init.sql` and `002_onboarding.sql` from `supabase/migrations`, then `supabase/seed.sql`.
3. Copy `.env.example` to `.env.local` and add your Project URL and publishable key.
4. Run `npm install`, then `npm run dev`.
5. Sign up, then make your account an admin:

```sql
update profiles set role='admin'
where id=(select id from auth.users where email='YOU@example.com');
```

Applications are reviewed at `/admin`.

## Current limitations
- Hackathon prototype with fictional demo data
- No payments or delivery
- Stock is only as accurate as the pharmacy's last update
- Licence expiry isn't rechecked after approval

## Planned
Search results map, pharmacy detail page, live updates and automated tests.

---
Built by Ayush Roy and team for Hack-Mas.
