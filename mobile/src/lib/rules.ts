// House rules helpers (Feature 004). Pure functions only, so they are unit-tested in rules.test.ts.
// The database (migration 022) checks the same limits again; these give the user an answer before saving.

export const RULE_CATEGORIES = ['curfew', 'visitors', 'quiet', 'utilities', 'cleaning', 'payments', 'safety', 'other'] as const;
export type RuleCategory = typeof RULE_CATEGORIES[number];

export const MAX_RULE = 300;   // characters per rule
export const MAX_RULES = 50;   // rules per house

export type Rule = { id: string; house_id: string; category: RuleCategory; body: string; position: number; updated_at: string };
export type Reader = { membership_id: string; boarder_name: string; read_at: string | null; up_to_date: boolean };

/** English names; screens pass them to t(`rules.cat.${key}`, ...) so Tagalog comes from i18n.ts. */
export const CATEGORY_LABEL: Record<RuleCategory, string> = {
  curfew: 'Curfew and gate',
  visitors: 'Visitors',
  quiet: 'Quiet hours',
  utilities: 'Water and electricity',
  cleaning: 'Cleanliness',
  payments: 'Rent and payments',
  safety: 'Safety',
  other: 'Other rules',
};

export function ruleError(text: string): 'empty' | 'too_long' | null {
  const v = text.trim();
  if (!/\S/.test(v)) return 'empty';
  if (v.length > MAX_RULE) return 'too_long';
  return null;
}

const known = (c: string): RuleCategory => ((RULE_CATEGORIES as readonly string[]).includes(c) ? (c as RuleCategory) : 'other');

/** Rules grouped by category in the fixed category order; inside a category, in the landlord's order. */
export function groupRules(rules: Rule[]): { category: RuleCategory; rules: Rule[] }[] {
  return RULE_CATEGORIES
    .map(category => ({
      category,
      rules: rules.filter(r => known(r.category) === category).sort((a, b) => a.position - b.position),
    }))
    .filter(g => g.rules.length > 0);
}

/** True when the house has rules that changed after the boarder last tapped "I've read the rules". */
export function needsRead(updatedAt: string | null, readAt: string | null, ruleCount: number): boolean {
  if (ruleCount <= 0 || !updatedAt) return false;
  if (!readAt) return true;
  return Date.parse(readAt) < Date.parse(updatedAt);
}

export function readSummary(readers: Reader[]): { read: number; total: number; notYet: string[] } {
  return {
    read: readers.filter(r => r.up_to_date).length,
    total: readers.length,
    notYet: readers.filter(r => !r.up_to_date).map(r => r.boarder_name),
  };
}

/** Maps an error from save_house_rule / delete_house_rule to an i18n key under "rules.". */
export function saveError(message: string): 'empty' | 'tooLong' | 'tooMany' | 'notAllowed' | 'saveFail' {
  if (message.includes('too_many_rules')) return 'tooMany';
  if (message.includes('rule_too_long')) return 'tooLong';
  if (message.includes('rule_empty')) return 'empty';
  if (message.includes('not_allowed')) return 'notAllowed';
  return 'saveFail';
}

/** What the landlord's home shows beside "House rules": how many rules, and how many current boarders read the latest. */
export function homeRulesStatus(ruleCount: number, read: number, total: number):
  { kind: 'none' } | { kind: 'count'; count: number } | { kind: 'countRead'; count: number; read: number; total: number } {
  if (ruleCount <= 0) return { kind: 'none' };
  if (total <= 0) return { kind: 'count', count: ruleCount };
  return { kind: 'countRead', count: ruleCount, read, total };
}
