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
    Vercel project "bahai-backend" (root directory bahai-backend) is connected to GitHub: every push to main deploys.
    SUPABASE_URL and CRON_SECRET are set. Add SUPABASE_SERVICE_ROLE_KEY yourself in
    Vercel > bahai-backend > Settings > Environment Variables (type: Sensitive), then redeploy.
    The daily cron (vercel.json) runs at 00:00 UTC = 8:00 AM Philippine time.
