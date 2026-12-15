// House rules data calls (Feature 004). RLS and the functions in migration 022 decide who may read or change what.
import { supabase } from './supabase';
import type { Reader, Rule, RuleCategory } from './rules';

export async function houseRules(houseId: string): Promise<{ rules: Rule[]; updatedAt: string | null }> {
  const [r, h] = await Promise.all([
    supabase.from('house_rules').select('id, house_id, category, body, position, updated_at')
      .eq('house_id', houseId).order('position'),
    supabase.from('boarding_houses').select('rules_updated_at').eq('id', houseId).limit(1),
  ]);
  if (r.error) throw r.error;
  return { rules: (r.data ?? []) as Rule[], updatedAt: (h.data?.[0] as any)?.rules_updated_at ?? null };
}

/** Adds a rule, or edits one when id is given. Returns the rule id. */
export async function saveRule(houseId: string, category: RuleCategory, body: string, id?: string): Promise<string> {
  const { data, error } = await supabase.rpc('save_house_rule',
    { p_house: houseId, p_category: category, p_body: body, ...(id ? { p_id: id } : {}) });
  if (error) throw error;
  return data as string;
}

export async function deleteRule(id: string): Promise<void> {
  const { error } = await supabase.rpc('delete_house_rule', { p_id: id });
  if (error) throw error;
}

export async function markRulesRead(membershipId: string): Promise<void> {
  const { error } = await supabase.rpc('mark_house_rules_read', { p_membership: membershipId });
  if (error) throw error;
}

/** When the boarder last read each house's rules: membership id -> read time. */
export async function myRuleReads(): Promise<Record<string, string>> {
  const { data } = await supabase.from('house_rule_reads').select('membership_id, read_at');
  return Object.fromEntries(((data ?? []) as { membership_id: string; read_at: string }[]).map(x => [x.membership_id, x.read_at]));
}

/** Landlord only: each current boarder and whether they read the latest rules. */
export async function ruleReaders(houseId: string): Promise<Reader[]> {
  const { data, error } = await supabase.rpc('house_rule_readers', { p_house: houseId });
  if (error) throw error;
  return (data ?? []) as Reader[];
}
