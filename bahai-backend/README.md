# BaHAI backend (Next.js on Vercel)

Routes
- GET  /api/cron/daily            Auto-confirm after 5 days, correction pushes, rent reminders. Needs `Authorization: Bearer $CRON_SECRET`.
- POST /api/notify/amendment      Instant push to a boarder after a correction. Needs the landlord's Supabase access token.

Run locally (PowerShell)
    npm install
    copy .env.example .env.local     # then fill in the three values
    npm run dev
    Invoke-RestMethod -Headers @{ Authorization = "Bearer YOUR_CRON_SECRET" } http://localhost:3000/api/cron/daily

Deploy
    Import the repo in Vercel, set Root Directory to the folder holding this project,
    add SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, CRON_SECRET, then deploy.
