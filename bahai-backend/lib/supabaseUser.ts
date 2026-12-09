import { createClient, type SupabaseClient } from '@supabase/supabase-js';

// A Supabase client that acts as the signed-in user: every query goes through Row Level Security
// exactly as in the app. Use this for anything the assistant reads. Needs the public anon key only.
export function userClient(token: string): SupabaseClient {
  return createClient(process.env.SUPABASE_URL!, process.env.SUPABASE_ANON_KEY!, {
    auth: { persistSession: false, autoRefreshToken: false },
    global: { headers: { Authorization: `Bearer ${token}` } },
  });
}
