# BaHAI backend (Next.js on Vercel)

Routes
- GET  /api/cron/daily            Auto-confirm after 5 days, correction pushes, rent reminders. Needs `Authorization: Bearer $CRON_SECRET`.
- POST /api/notify/amendment      Instant push to a boarder after a correction. Needs the landlord's Supabase access token.
- POST /api/notify/message        Push for a new chat message (Feature 002). Needs the author's access token.
- POST /api/assistant             "Ask BaHAI" (Feature 003). Boarders only. Body: { question, history?, image?, lang }.
                                  Streams a plain-text answer. Reads data with the boarder's own token (RLS), never writes.
- POST /api/assistant/transcribe  Voice question to text (Feature 003). Boarders only. Body: { audio (base64), mediaType }.

Both assistant routes count toward a daily limit per boarder (AI_DAILY_LIMIT, default 30; table ai_usage).
Models (lib/models.ts): with ANTHROPIC_API_KEY set, Claude Haiku 5.5 answers text and photos (Gemini flash-lite
answers when Claude is busy or out of credit, if GOOGLE_GENERATIVE_AI_API_KEY is set; voice then goes to Gemini).
Otherwise, with HF_TOKEN set, Hugging Face Inference Providers answers through router.huggingface.co
(OpenAI-compatible): Gemma 4 26B-A4B for text and photos (Qwen3-VL 30B-A3B when Gemma is busy) and Whisper large-v3
turbo for voice. Free HF accounts get no monthly credits, so the account needs bought credits or PRO.
Otherwise, with GOOGLE_GENERATIVE_AI_API_KEY set (free tier; OPENROUTER_API_KEY adds OpenRouter's free Gemma 4
as a last backup for text and photos), Gemini 3.5 Flash-Lite (then 3.8 Flash) answers text and photo questions
and gemini-3.5-transcribe handles voice, both straight from Google (free tier, no card; Google may use free-tier
prompts to improve its products). Otherwise ANTHROPIC_API_KEY sends text and photos to Claude Haiku 5.5 and
OPENAI_API_KEY sends voice to gpt-4o-mini-transcribe. With no key, Vercel AI Gateway is used (OIDC sign-in, needs
a card on the Vercel account before its free credit works).
Topic limit: the prompt tells the model to answer only about the boarder's stay (rent, bills, payments, receipts,
amenities, house rules, using the app) and to reply OUT_OF_SCOPE otherwise. The route holds back the first words;
if they are OUT_OF_SCOPE it stops the model and answers 422 { error: "out_of_scope" }, and the app shows a fixed
message. An off-topic question still counts toward the daily limit.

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
