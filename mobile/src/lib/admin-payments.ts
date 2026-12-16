// Admin: payments and receipts kept apart by boarding house (Feature 005).
// Pure functions only, so they are unit-tested in admin-payments.test.ts. No database change:
// admins can already read every house, membership, payment and receipt line under RLS.

export type AdminHouse = { id: string; name: string; landlord_name: string | null };

/** One payment as the admin screens use it, already tied to its house. */
export type AdminPay = {
  id: string; house_id: string; amount_centavos: number; paid_at: string;
  status: 'pending' | 'confirmed'; boarder_name: string; moved_out: boolean;
};

/** Shape PostgREST returns for payments(…, memberships(house_id, status, profiles!boarder_id(name))). */
export type PayRow = {
  id: string; amount_centavos: number; paid_at: string; status: string;
  memberships: { house_id: string; status: string; profiles: { name: string } | null } | null;
};

/** Rows without a house (should not happen under the schema) are left out rather than shown under the wrong house. */
export function toAdminPays(rows: PayRow[]): AdminPay[] {
  const out: AdminPay[] = [];
  for (const r of rows) {
    if (!r.memberships?.house_id) continue;
    out.push({
      id: r.id, house_id: r.memberships.house_id, amount_centavos: Number(r.amount_centavos), paid_at: r.paid_at,
      status: r.status === 'confirmed' ? 'confirmed' : 'pending',
      boarder_name: r.memberships.profiles?.name ?? '', moved_out: r.memberships.status === 'archived',
    });
  }
  return out;
}

export type HouseSummary = AdminHouse & { count: number; total: number; waiting: number; latest: string | null };

/** One line per house, every house listed (even with no payments), in name order. */
export function houseSummaries(houses: AdminHouse[], pays: AdminPay[]): HouseSummary[] {
  const by = new Map<string, HouseSummary>(houses.map(h => [h.id, { ...h, count: 0, total: 0, waiting: 0, latest: null }]));
  for (const p of pays) {
    const s = by.get(p.house_id);
    if (!s) continue;
    s.count += 1;
    s.total += p.amount_centavos;
    if (p.status === 'pending') s.waiting += 1;
    if (!s.latest || p.paid_at > s.latest) s.latest = p.paid_at;
  }
  return [...by.values()].sort((a, b) => a.name.localeCompare(b.name) || a.id.localeCompare(b.id));
}

/** Year-month of a payment in the Philippines (UTC+8, no daylight saving), e.g. "2026-12". */
export function monthKey(iso: string): string {
  const d = new Date(new Date(iso).getTime() + 8 * 3600_000);
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`;
}

export type MonthGroup = { month: string; total: number; pays: AdminPay[] };

/** One house's payments by month, newest month first, newest payment first inside a month. */
export function monthGroups(pays: AdminPay[]): MonthGroup[] {
  const by = new Map<string, MonthGroup>();
  for (const p of [...pays].sort((a, b) => b.paid_at.localeCompare(a.paid_at) || a.id.localeCompare(b.id))) {
    const k = monthKey(p.paid_at);
    const g = by.get(k) ?? { month: k, total: 0, pays: [] };
    g.total += p.amount_centavos;
    g.pays.push(p);
    by.set(k, g);
  }
  return [...by.values()].sort((a, b) => b.month.localeCompare(a.month));
}

/** First day of a "YYYY-MM" key as a Date at noon UTC, safe to format as month and year in any time zone. */
export const monthDate = (key: string) => new Date(`${key}-01T12:00:00Z`);
