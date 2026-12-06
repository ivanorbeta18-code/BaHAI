// Money helpers. Money is always whole centavos (integers); pesos exist only as text on screen.
// Pure functions with no React Native imports, so `npm test` can run them in plain Node.

/** Largest amount Postgres `int` columns can hold (about ₱21.4 million). */
export const MAX_CENTAVOS = 2_147_483_647;

/**
 * Turn what someone typed into centavos, or null if it is not a valid amount.
 * Accepts "1500", "1,500", "1500.5", "₱ 1,500.50". Rejects negatives, letters,
 * more than 2 decimal places and amounts too big for the database.
 * Works on the text itself, so there is no floating-point rounding (1.005 is refused, not rounded).
 */
export function parsePesos(input: string): number | null {
  const s = input.trim().replace(/^₱\s*/, '').replace(/,(?=\d{3}(\D|$))/g, '');
  const m = /^(\d+)(?:\.(\d{0,2}))?$/.exec(s);
  if (!m) return null;
  const whole = Number(m[1]);
  const frac = Number((m[2] ?? '').padEnd(2, '0'));
  const c = whole * 100 + frac;
  return Number.isSafeInteger(c) && c <= MAX_CENTAVOS ? c : null;
}

/** Centavos back to text for an input box: 150000 → "1500", 150050 → "1500.50". */
export function centavosToInput(c: number): string {
  const whole = Math.trunc(c / 100);
  const frac = Math.abs(c % 100);
  return frac === 0 ? String(whole) : `${whole}.${String(frac).padStart(2, '0')}`;
}

/** "₱1,500.00" for display. */
export const peso = (centavos: number) =>
  '₱' + (centavos / 100).toLocaleString('en-PH', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

/** Running total of typed lines; blank or invalid lines count as zero. */
export function totalOf(amounts: string[]): number {
  return amounts.reduce((a, v) => a + (parsePesos(v) ?? 0), 0);
}

export type Item = { label: string; amount_centavos: number };

/**
 * Check receipt lines before sending them. Mirrors record_payment/amend_payment in the database:
 * at least one line, every line has a name and an amount above zero, total fits in the database.
 */
export function buildItems(lines: { label: string; amount: string }[]):
  { ok: true; items: Item[]; total: number } | { ok: false; error: 'no_items' | 'bad_item' | 'too_big' } {
  if (lines.length === 0) return { ok: false, error: 'no_items' };
  const items: Item[] = [];
  for (const l of lines) {
    const c = parsePesos(l.amount);
    if (!l.label.trim() || c === null || c <= 0) return { ok: false, error: 'bad_item' };
    items.push({ label: l.label.trim(), amount_centavos: c });
  }
  const total = items.reduce((a, i) => a + i.amount_centavos, 0);
  if (total > MAX_CENTAVOS) return { ok: false, error: 'too_big' };
  return { ok: true, items, total };
}

/** Partial, exact or advance compared with what is due. */
export function paymentKind(total: number, due: number): 'partial' | 'exact' | 'advance' {
  return total < due ? 'partial' : total > due ? 'advance' : 'exact';
}

/** Same house rule the database applies; null means allowed. */
export function houseRuleError(total: number, due: number,
  house: { accepts_partial: boolean; accepts_advance: boolean }):
  null | 'partial_not_accepted' | 'advance_not_accepted' {
  const k = paymentKind(total, due);
  if (k === 'partial' && !house.accepts_partial) return 'partial_not_accepted';
  if (k === 'advance' && !house.accepts_advance) return 'advance_not_accepted';
  return null;
}

/** Owed and advance from total charged and total paid (same as my_dues in the database). */
export function dues(charged: number, paid: number): { owed: number; advance: number } {
  return { owed: Math.max(charged - paid, 0), advance: Math.max(paid - charged, 0) };
}
