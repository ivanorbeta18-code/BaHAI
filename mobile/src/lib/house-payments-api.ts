// Per-house payments, data calls (Feature 005). Read only. RLS scopes every query to the signed-in person:
// admin reads all houses and payments; a landlord their own houses (and moved-out boarders only with a grant);
// a boarder their own payments and the houses they live or lived in.
import { supabase } from './supabase';
import { toAdminPays, type AdminHouse, type AdminPay, type PayRow } from './house-payments';

const PAGE = 1000; // Supabase returns at most 1000 rows per request, so payments are read in pages.

/** Houses this person can see, or just one when houseId is given, with landlord names. */
export async function listHouses(houseId?: string): Promise<AdminHouse[]> {
  let q = supabase.from('boarding_houses').select('id, name, profiles!landlord_id(name)').order('name');
  if (houseId) q = q.eq('id', houseId);
  const { data, error } = await q;
  if (error) throw error;
  return ((data ?? []) as any[]).map(x => ({ id: x.id, name: x.name, landlord_name: x.profiles?.name ?? null }));
}

/** Payments this person can see, or one house's, each tied to its house and boarder. Newest first. */
export async function listPays(houseId?: string): Promise<AdminPay[]> {
  const rows: PayRow[] = [];
  for (let from = 0; ; from += PAGE) {
    let q = supabase.from('payments')
      .select('id, amount_centavos, paid_at, status, memberships!inner(house_id, status, profiles!boarder_id(name))')
      .order('paid_at', { ascending: false }).order('id').range(from, from + PAGE - 1);
    if (houseId) q = q.eq('memberships.house_id', houseId);
    const { data, error } = await q;
    if (error) throw error;
    rows.push(...((data ?? []) as unknown as PayRow[]));
    if ((data ?? []).length < PAGE) break;
  }
  return toAdminPays(rows);
}

/** Ids of the houses that are current for this person: ones they own, plus ones they still live in. */
export async function currentHouseIds(userId: string): Promise<string[]> {
  const [own, live] = await Promise.all([
    supabase.from('boarding_houses').select('id').eq('landlord_id', userId),
    supabase.from('memberships').select('house_id').eq('boarder_id', userId).eq('status', 'active'),
  ]);
  if (own.error) throw own.error;
  if (live.error) throw live.error;
  return [...((own.data ?? []) as { id: string }[]).map(x => x.id), ...((live.data ?? []) as { house_id: string }[]).map(x => x.house_id)];
}
