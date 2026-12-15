import { NextRequest, NextResponse } from 'next/server';
import { streamText, type ModelMessage } from 'ai';
import { buildContext, readHead, systemPrompt, validateAsk, type Snapshot } from '@/lib/assistant';
import { boarderFor, cors, fail, releaseQuestion } from '@/lib/http';
import { chatModel } from '@/lib/models';

export const dynamic = 'force-dynamic';
export const maxDuration = 60;

const MANILA_MS = 8 * 3600 * 1000;

export function OPTIONS() { return new NextResponse(null, { status: 204, headers: cors }); }

// "Ask BaHAI": answers a boarder's question about their own boarding house, streamed as plain text.
// Read-only by design: the only database calls here are SELECTs made with the boarder's own token,
// so Row Level Security limits the assistant to that boarder's records. No tools, no writes.
export async function POST(req: NextRequest) {
  const body = await req.json().catch(() => null);
  const ask = validateAsk(body);
  if (!ask.ok) return fail(ask.error, ask.error === 'image_too_large' ? 413 : 400);

  const who = await boarderFor(req);
  if (who instanceof NextResponse) return who;
  const { user, db } = who;

  let snap: Snapshot;
  try { snap = await loadSnapshot(db, user.id, who.name); }
  catch { await releaseQuestion(user.id); return fail('server_error', 500); }
  const today = new Date(Date.now() + MANILA_MS).toISOString().slice(0, 10);

  const messages: ModelMessage[] = ask.value.history.map(h => ({ role: h.role, content: h.text }));
  messages.push({
    role: 'user',
    content: ask.value.image
      ? [{ type: 'file', data: ask.value.image.data, mediaType: ask.value.image.mediaType }, { type: 'text', text: ask.value.question }]
      : ask.value.question,
  });

  // Our own stop switch: the boarder leaving stops the model, and so does an out-of-scope reply.
  const stop = new AbortController();
  req.signal.addEventListener('abort', () => stop.abort(), { once: true });
  let refused = false;

  const result = streamText({
    model: chatModel(),
    system: `${systemPrompt(ask.value.lang)}\n\n<records>\n${buildContext(snap, today)}\n</records>`,
    messages,
    maxOutputTokens: 700,
    abortSignal: stop.signal,
    // Give up well before Vercel's 60-second limit, so the boarder sees an error instead of a spinner
    // and the question can be given back. No retries: a rate-limited retry can wait most of a minute.
    maxRetries: 0,
    timeout: { totalMs: 45_000, firstChunkMs: 25_000 },
    onStepError: ({ error }) => console.error('assistant model error', describe(error)),
    onError: async ({ error }) => {
      console.error('assistant stream error', describe(error));
      // The boarder got no answer, so the question shouldn't count. A boarder pressing Stop keeps it counted.
      if (!req.signal.aborted) await releaseQuestion(user.id);
    },
    onAbort: async () => {
      if (req.signal.aborted || refused) return; // the boarder pressed Stop or left, or we refused the topic
      console.error('assistant timed out waiting for the AI provider');
      await releaseQuestion(user.id);
    },
  });

  // Hold back the first words until we know the answer is not the OUT_OF_SCOPE marker, so an
  // off-topic question gets the app's fixed error message instead of an answer.
  const words = result.textStream[Symbol.asyncIterator]();
  const { verdict, head, done } = await readHead(words);
  if (verdict === 'refuse') {
    refused = true;
    stop.abort();
    return fail('out_of_scope', 422);
  }
  // The model failed or timed out before a word (onError / onAbort already gave the question back).
  if (done && !/\S/.test(head)) return fail('server_error', 502);

  const enc = new TextEncoder();
  const answer = new ReadableStream<Uint8Array>({
    start(c) { c.enqueue(enc.encode(head)); if (done) c.close(); },
    async pull(c) {
      const next = await words.next();
      if (next.done) c.close(); else c.enqueue(enc.encode(next.value));
    },
    cancel() { stop.abort(); },
  });
  return new Response(answer, { headers: { ...cors, 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store' } });
}

/** Error text for the logs, with the provider's HTTP status when there is one (for example 429 rate limit). */
function describe(e: unknown): string {
  if (!(e instanceof Error)) return String(e);
  const status = (e as { statusCode?: number }).statusCode;
  return status ? `${status} ${e.message}` : e.message;
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Db = any;

async function loadSnapshot(db: Db, uid: string, name: string): Promise<Snapshot> {
  const mem = await db.from('memberships')
    .select('id, status, move_in, moved_out_on, monthly_fee_centavos, house_id, boarding_houses(name, rules_updated_at, rent_mode, accepts_partial, accepts_advance, profiles(name))')
    .eq('boarder_id', uid).order('status').order('move_in', { ascending: false });
  if (mem.error) throw mem.error;
  const rows = (mem.data ?? []) as any[];
  if (!rows.length) return { name, houses: [], payments: [] };

  const houseIds = Array.from(new Set(rows.map(r => r.house_id)));
  const memIds = rows.map(r => r.id);
  const [am, dues, pay, rules] = await Promise.all([
    db.from('amenities').select('house_id, name, price_centavos').in('house_id', houseIds).eq('active', true).order('name'),
    db.rpc('my_dues'),
    db.from('payments')
      .select('membership_id, paid_at, amount_centavos, status, receipt_items(label, amount_centavos), payment_amendments(old_amount_centavos, new_amount_centavos, changed_at)')
      .in('membership_id', memIds).order('paid_at', { ascending: false }).limit(30),
    // House rules (Feature 004). RLS returns only the houses the boarder lives in now.
    db.from('house_rules').select('house_id, category, body, position').in('house_id', houseIds).order('position'),
  ]);
  if (am.error || dues.error || pay.error) throw am.error ?? dues.error ?? pay.error;
  const dueBy = new Map<string, any>(((dues.data ?? []) as any[]).map(d => [d.membership_id, d]));

  return {
    name,
    houses: rows.map(r => ({
      membership_id: r.id, status: r.status, move_in: r.move_in, moved_out_on: r.moved_out_on,
      monthly_fee_centavos: r.monthly_fee_centavos,
      house: {
        name: r.boarding_houses?.name ?? '—',
        // A failed rules query should not stop the answer about rent, so it counts as no rules.
        rules: rules.error ? [] : ((rules.data ?? []) as any[]).filter(x => x.house_id === r.house_id)
          .map(x => ({ category: x.category, body: x.body })),
        rules_updated_at: r.boarding_houses?.rules_updated_at ?? null,
        rent_mode: r.boarding_houses?.rent_mode ?? 'bundled',
        accepts_partial: !!r.boarding_houses?.accepts_partial, accepts_advance: !!r.boarding_houses?.accepts_advance,
        landlord_name: r.boarding_houses?.profiles?.name ?? null,
      },
      amenities: r.boarding_houses?.rent_mode === 'itemized'
        ? ((am.data ?? []) as any[]).filter(a => a.house_id === r.house_id).map(a => ({ name: a.name, price_centavos: a.price_centavos }))
        : [],
      owed_centavos: dueBy.has(r.id) ? Number(dueBy.get(r.id).owed_centavos) : null,
      advance_centavos: dueBy.has(r.id) ? Number(dueBy.get(r.id).advance_centavos) : null,
    })),
    payments: ((pay.data ?? []) as any[]).map(p => ({
      membership_id: p.membership_id, paid_at: p.paid_at, amount_centavos: p.amount_centavos, status: p.status,
      items: p.receipt_items ?? [], amendments: p.payment_amendments ?? [],
    })),
  };
}
