// Bottom tabs (Feature 007): Home, boarding houses and Account for every role, like the Atome app.
// Pure functions only, so they are unit-tested in tabs.test.ts.

export type Tab = 'home' | 'houses' | 'account';
export type Role = 'boarder' | 'landlord' | 'admin';
export const TABS: Tab[] = ['home', 'houses', 'account'];

/** The tab named in the address (?tab=houses), or Home. */
export function parseTab(v: unknown): Tab {
  const s = Array.isArray(v) ? v[0] : v;
  return s === 'houses' || s === 'account' ? s : 'home';
}

/** Label of each tab, in English, for t() defaults. Boarders read "BH"; landlords and the admin read "Houses". */
export function tabLabel(tab: Tab, role: string | null): { key: string; en: string } {
  if (tab === 'home') return { key: 'tabs.home', en: 'Home' };
  if (tab === 'account') return { key: 'tabs.account', en: 'Account' };
  return role === 'boarder' ? { key: 'tabs.bh', en: 'BH' } : { key: 'tabs.houses', en: 'Houses' };
}

/** First name for the Home greeting ("Hi, Maria"). */
export function firstName(name: string | null | undefined): string {
  return (name ?? '').trim().split(/\s+/)[0] ?? '';
}

/** A new display name: trimmed, inner spaces collapsed, 2 to 60 characters. null = not allowed. */
export function cleanName(v: string): string | null {
  const s = v.trim().replace(/\s+/g, ' ');
  return s.length >= 2 && s.length <= 60 ? s : null;
}

/** Why deleting the account was refused, from the database error (migration 025). */
export type DeleteRefusal = 'last_admin' | 'landlord_has_boarders' | 'already_inactive' | 'other';
export function deleteRefusal(message: string | null | undefined): DeleteRefusal {
  const m = message ?? '';
  if (m.includes('last_admin')) return 'last_admin';
  if (m.includes('landlord_has_boarders')) return 'landlord_has_boarders';
  if (m.includes('already_inactive')) return 'already_inactive';
  return 'other';
}

/** Sign-in refused because the account was deleted (Supabase Auth reports it as a banned user). */
export function isDeletedAccountError(e: { code?: string; message?: string } | null | undefined): boolean {
  if (!e) return false;
  return e.code === 'user_banned' || /banned/i.test(e.message ?? '');
}

type Boarder = { id: string; house_id: string };
/** Landlord dashboard numbers. owedBy: membership id -> centavos still owed. */
export function landlordStats(houses: { id: string }[], boarders: Boarder[], owedBy: Record<string, number>) {
  const mine = boarders.filter(b => houses.some(h => h.id === b.house_id));
  const unpaid = mine.filter(b => (owedBy[b.id] ?? 0) > 0);
  return {
    houses: houses.length,
    boarders: mine.length,
    unpaid: unpaid.length,
    toCollect: unpaid.reduce((a, b) => a + (owedBy[b.id] ?? 0), 0),
  };
}
