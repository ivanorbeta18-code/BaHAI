import { createClient, type SupabaseClient } from '@supabase/supabase-js';

// Service role bypasses RLS. Use only inside server route handlers.
// Created on first use, not at import, so `next build` works without the secret (preview builds
// don't get SUPABASE_SERVICE_ROLE_KEY; a route that needs it then fails at request time instead).
let client: SupabaseClient | null = null;
function get(): SupabaseClient {
  if (!client) {
    client = createClient(process.env.SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!, { auth: { persistSession: false } });
  }
  return client;
}
export const admin = new Proxy({} as SupabaseClient, {
  get: (_t, prop) => {
    const c = get();
    const v = (c as any)[prop];
    return typeof v === 'function' ? v.bind(c) : v;
  },
});
