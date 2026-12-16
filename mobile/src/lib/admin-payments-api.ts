// Admin per-house payments, data calls (Feature 005). Read only: RLS lets the admin read every house,
// membership and payment (policies h_read, m_read, pay_read). Nothing here writes.
import { supabase } from './supabase';
import { toAdminPays, type AdminHouse, type AdminPay, type PayRow } from './admin-payments';

const PAGE = 1000; // Supabase returns at most 1000 rows per request, so payments are read in pages.

/** All houses, or just one when houseId is given, with landlord names. */
export async function adminHouses(houseId?: string): Promise<AdminHouse[]> {
  let q = supabase.from('boarding_houses').select('id, name, profiles!landlord_id(name)').order('name');
  if (houseId) q = q.eq('id', houseId);
  const { data, error } = await q;
  if (error) throw error;
  return ((data ?? []) as any[]).map(x => ({ id: x.id, name: x.name, landlord_name: x.profiles?.name ?? null }));
}

/** Every payment, or one house's payments, each tied to its house and boarder. Newest first. */
export async function adminPays(houseId?: string): Promise<AdminPay[]> {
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
