# BaHAI - Boarding House Rental Manager

Feature 001 (core rent & dues) built per the Spec Kit pack: React Native (Expo SDK 58) app in `mobile/`,
Next.js backend on Vercel in `bahai-backend/`, Supabase Postgres + RLS in `supabase/migrations/`.

The app runs on **Android, iPhone (iOS) and the web** from the same code.

## 1. First-time setup (PowerShell, inside `mobile/`)
    npm install
    npx expo install --fix          # aligns native package versions with SDK 58
    copy .env.example .env          # then fill in the Supabase URL + anon key

## 2. Try it on a phone right now (no build)
    npx expo start
- Android: scan the QR code with Expo Go.
- iPhone: install **Expo Go** from the App Store, then scan the QR code with the iPhone **Camera** app.
  If the phone and PC are on different networks, use `npx expo start --tunnel`.

## 3. Install BaHAI as a real app (its own icon, no Expo Go)
One-time: `npm install -g eas-cli` then `eas login` (account `ivanorbs`). Builds run in Expo's cloud,
so a Mac is **not** needed, even for iOS.

| Target | Command | Result |
|---|---|---|
| Android phone | `npm run build:android` | `.apk` link / QR - open on the phone and install |
| iPhone (test) | `eas device:create` then `npm run build:ios` | Ad-hoc build installable on registered iPhones |
| iPhone (TestFlight / App Store) | `npm run build:all` then `npm run submit:ios` | Upload to App Store Connect |
| iOS Simulator (Mac only) | `npm run build:ios-sim` | `.app` for the Simulator |

iOS device builds need an **Apple Developer Program** membership (USD 99/year). EAS asks for the Apple ID
on the first build and creates the certificates and push key for you. Before building, set the Supabase
values as EAS environment variables (`eas env:create`) or keep them in `mobile/.env`, which EAS uploads.

## 4. Web app (works on any phone or computer, installable on iPhone)
The Vercel project **bahai-web** is already created (team ivanorbeta-s-projects) with the Supabase env vars set.
Deploy from PowerShell inside `mobile/`:

    npm install
    npm run web                                   # optional: preview at http://localhost:8081
    npx vercel link --yes --project bahai-web --scope ivanorbeta-s-projects
    npx vercel deploy --prod                      # prints the live URL (https://bahai-web.vercel.app)

Redeploy after changes with `npx vercel deploy --prod`. On an iPhone, open the URL in Safari > Share >
**Add to Home Screen** and BaHAI opens full-screen with its icon. On a computer it shows as a centered
phone-width app. Push notifications are phone-app only; everything else works the same.

## 5. Backend
See `bahai-backend/README.md` (daily cron for 5-day auto-confirm and rent reminders, instant correction pushes).
Set `EXPO_PUBLIC_API_URL` in `mobile/.env` to the deployed backend URL.

## 6. Admin (Feature 001)
Admins use the same app (phone or web). Make an account an admin once in the Supabase SQL editor:

    update profiles set role = 'admin'
    where id = (select id from auth.users where email = 'admin-email@example.com');

The admin home shows: **Users and roles** (make a user a landlord; people who chose "Landlord" at sign-up are
listed first), **Boarding houses** (create a house for a landlord), and **Archive access requests**
(grant a landlord 30 days of read-only access to one moved-out boarder's records, or deny).
Landlords find moved-out boarders under **Past boarders** and request access there.
Database changes for this live in `supabase/migrations/011_admin_archive.sql` and `012_lock_function_access.sql`.

## 7. Ask BaHAI (Feature 003)
Boarders tap **Ask BaHAI about my rent** on the home screen and ask by typing, speaking or adding a photo.
The assistant also answers from the house rules (section 8). Backend details: `bahai-backend/README.md`.

## 8. House rules (Feature 004)
Landlords open **House rules** from their home screen (or Rent settings) and add, edit or remove rules, each in a
category such as Curfew and gate, Visitors or Quiet hours (up to 50 rules of 300 characters each). Boarders open
**House rules** on their house card. After any change, boarders see a reminder on the home screen until they tap
**I've read the rules**, and the landlord sees how many boarders have read the latest version and who hasn't.
Database: `supabase/migrations/022_house_rules.sql`. Apply it before deploying the app and backend that use it.

## 9. Checking for bugs
See `docs/TESTING.md`: unit tests, the database acceptance tests, advisors, and a click-through checklist per role.

## Notes
- Money is integer centavos everywhere. Isolation is enforced by RLS, never by the UI.
