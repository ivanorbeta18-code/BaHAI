import { NextRequest, NextResponse } from 'next/server';
import type { SupabaseClient, User } from '@supabase/supabase-js';
import { admin } from './supabaseAdmin';
import { userClient } from './supabaseUser';

// The BaHAI web app runs on another domain. Auth is by Bearer token (no cookies), so '*' is safe here.
export const cors: Record<string, string> = {
  'Access-Control-Allow-Origin': process.env.WEB_APP_ORIGIN ?? '*',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
  'Access-Control-Allow-Headers': 'Authorization, Content-Type',
};
export const fail = (error: string, status: number) => NextResponse.json({ error }, { status, headers: cors });

export const DAILY_LIMIT = Number(process.env.AI_DAILY_LIMIT ?? 30);

/** Signed-in boarder for an assistant route, after the daily question limit; or an error response. */
export async function boarderFor(req: NextRequest):
  Promise<{ user: User; db: SupabaseClient; lang: 'en' | 'tl'; name: string } | NextResponse> {
  const token = req.headers.get('authorization')?.replace(/^Bearer /, '');
  if (!token) return fail('unauthorized', 401);
  const { data: u } = await admin.auth.getUser(token);
  if (!u.user) return fail('unauthorized', 401);
  const db = userClient(token);
  const p = await db.from('profiles').select('role, lang, name').eq('id', u.user.id).single();
  if (p.data?.role !== 'boarder') return fail('boarders_only', 403);
  const claim = await admin.rpc('claim_ai_question', { p_user: u.user.id, p_limit: DAILY_LIMIT });
  if (claim.error) return fail('server_error', 500);
  if (claim.data !== true) return fail('daily_limit', 429);
  return { user: u.user, db, lang: p.data.lang === 'tl' ? 'tl' : 'en', name: p.data.name ?? '' };
}

/** Gives back today's question when the assistant could not answer, so a failure doesn't use up the limit. */
export async function releaseQuestion(userId: string): Promise<void> {
  const r = await admin.rpc('release_ai_question', { p_user: userId });
  if (r.error) console.error('release_ai_question failed', r.error.message);
}
