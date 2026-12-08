# BaHAI backend (Next.js on Vercel)

Routes
- GET  /api/cron/daily            Auto-confirm after 5 days, correction pushes, rent reminders. Needs `Authorization: Bearer $CRON_SECRET`.
- POST /api/notify/amendment      Instant push to a boarder after a correction. Needs the landlord's Supabase access token.
- POST /api/notify/message        Push for a new chat message (Feature 002). Needs the author's access token.
- POST /api/assistant             "Ask BaHAI" (Feature 003). Boarders only. Body: { question, history?, image?, lang }.
                                  Streams a plain-text answer. Reads data with the boarder's own token (RLS), never writes.
- POST /api/assistant/transcribe  Voice question to text (Feature 003). Boarders only. Body: { audio (base64), mediaType }.

Both assistant routes count toward a daily limit per boarder (AI_DAILY_LIMIT, default 30; table ai_usage).
Models run through Vercel AI Gateway: anthropic/claude-haiku-5.5 for text and photos, openai/gpt-4o-mini-transcribe for voice.
On Vercel the gateway signs in with the project's OIDC token, so no AI key is stored. Enable AI Gateway for the team once
(Vercel dashboard > AI Gateway); it includes free monthly credit.

Run locally (PowerShell)
    npm install
    copy .env.example .env.local     # then fill in the three values
    npm run dev
    Invoke-RestMethod -Headers @{ Authorization = "Bearer YOUR_CRON_SECRET" } http://localhost:3000/api/cron/daily

Deploy
    Vercel project "bahai-backend" (root directory bahai-backend) is connected to GitHub: every push to main deploys.
    SUPABASE_URL, SUPABASE_ANON_KEY and CRON_SECRET are set. Add SUPABASE_SERVICE_ROLE_KEY yourself in
    Vercel > bahai-backend > Settings > Environment Variables (type: Sensitive), then redeploy.
    The daily cron (vercel.json) runs at 00:00 UTC = 8:00 AM Philippine time.
