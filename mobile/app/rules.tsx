import { useCallback, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { useFocusEffect, useLocalSearchParams, useRouter } from 'expo-router';
import { useTranslation } from 'react-i18next';
import { supabase } from '../src/lib/supabase';
import { confirmAsync } from '../src/lib/confirm';
import {
  CATEGORY_LABEL, MAX_RULE, MAX_RULES, RULE_CATEGORIES, groupRules, needsRead, readSummary, ruleError, saveError,
  type Reader, type Rule, type RuleCategory,
} from '../src/lib/rules';
import { deleteRule, houseRules, markRulesRead, myRuleReads, ruleReaders, saveRule } from '../src/lib/rules-api';
import { colors, radius } from '../src/theme';
import { Body, Button, ErrorText, Field, Screen, Title } from '../components/ui';

// Feature 004. One screen for both sides:
//   landlord: add, edit and remove rules, and see which boarders read the latest version;
//   boarder (membership param): read the rules and tap "I've read the rules" after a change.
export default function HouseRules() {
  const { t, i18n } = useTranslation();
  const router = useRouter();
  const { house, name = '', membership } = useLocalSearchParams<{ house: string; name?: string; membership?: string }>();
  const [role, setRole] = useState<string | null>(null);
  const [rules, setRules] = useState<Rule[]>([]);
  const [updatedAt, setUpdatedAt] = useState<string | null>(null);
  const [readAt, setReadAt] = useState<string | null>(null);
  const [readers, setReaders] = useState<Reader[]>([]);
  const [loaded, setLoaded] = useState(false);
  const [category, setCategory] = useState<RuleCategory>('curfew');
  const [text, setText] = useState('');
  const [editing, setEditing] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const locale = i18n.language === 'tl' ? 'fil-PH' : 'en-PH';
  const day = (iso: string) => new Date(iso).toLocaleDateString(locale, { year: 'numeric', month: 'short', day: 'numeric' });
  const label = (c: RuleCategory) => t(`rules.cat.${c}`, CATEGORY_LABEL[c]);
  const errText = (message: string) => {
    const key = saveError(message);
    const en = {
      empty: 'Write the rule first.', tooLong: 'Keep each rule under 300 characters.',
      tooMany: 'A house can have up to 50 rules.', notAllowed: 'Only the landlord of this house can change its rules.',
      saveFail: 'Could not save. Try again.',
    }[key];
    return t(`rules.${key}`, en);
  };

  const load = useCallback(async () => {
    if (!house) return;
    const u = await supabase.auth.getUser();
    const r = u.data.user ? await supabase.from('profiles').select('role').eq('id', u.data.user.id).single() : null;
    const myRole = r?.data?.role ?? 'boarder';
    setRole(myRole);
    try {
      const data = await houseRules(house);
      setRules(data.rules); setUpdatedAt(data.updatedAt);
      if (myRole === 'landlord') setReaders(await ruleReaders(house).catch(() => []));
      if (myRole === 'boarder' && membership) setReadAt((await myRuleReads())[membership] ?? null);
      setError(null);
    } catch {
      setError(t('rules.loadFail', 'Could not load the house rules. Go back and try again.'));
    }
    setLoaded(true);
  }, [house, membership, t]);
  useFocusEffect(useCallback(() => { load(); }, [load]));

  const isLandlord = role === 'landlord';
  const groups = groupRules(rules);
  const unread = role === 'boarder' && !!membership && needsRead(updatedAt, readAt, rules.length);
  const summary = readSummary(readers);
  const problem = ruleError(text);

  function startEdit(r: Rule) {
    setEditing(r.id); setCategory(r.category); setText(r.body); setError(null);
  }
  function stopEdit() {
    setEditing(null); setText(''); setError(null);
  }

  async function onSave() {
    if (!house) return;
    if (problem === 'empty') return setError(errText('rule_empty'));
    if (problem === 'too_long') return setError(errText('rule_too_long'));
    if (!editing && rules.length >= MAX_RULES) return setError(errText('too_many_rules'));
    setBusy(true); setError(null);
    try {
      await saveRule(house, category, text.trim(), editing ?? undefined);
      stopEdit();
      await load();
    } catch (e: any) {
      setError(errText(String(e?.message ?? '')));
    }
    setBusy(false);
  }

  async function onRemove(r: Rule) {
    const ok = await confirmAsync(t('rules.removeTitle', 'Remove this rule?'), r.body,
      t('amen.remove', 'Remove'), t('cancel', 'Cancel'));
    if (!ok) return;
    try {
      await deleteRule(r.id);
      if (editing === r.id) stopEdit();
      await load();
    } catch (e: any) {
      setError(errText(String(e?.message ?? '')));
    }
  }

  async function onRead() {
    if (!membership) return;
    setBusy(true); setError(null);
    try { await markRulesRead(membership); await load(); }
    catch (e: any) { setError(errText(String(e?.message ?? ''))); }
    setBusy(false);
  }

  let n = 0; // numbers the rules 1, 2, 3 ... across categories, so boarders can refer to "rule 4"
  return (
    <Screen>
      <Title>{t('rules.title', 'House rules')}</Title>
      {name ? <Text style={s.house}>{name}</Text> : null}
      {updatedAt && rules.length > 0 && (
        <Text style={s.muted}>{t('rules.updated', 'Last updated {{date}}', { date: day(updatedAt) })}</Text>
      )}

      {unread && (
        <View style={[s.card, s.warnCard]}>
          <Text style={s.bodyInk}>
            {readAt
              ? t('rules.changedSince', 'Your landlord changed the rules since you last read them. Please read them again.')
              : t('rules.pleaseRead', 'Please read your house rules.')}
          </Text>
        </View>
      )}

      {isLandlord && summary.total > 0 && rules.length > 0 && (
        <View style={s.card}>
          <Text style={s.bodyInk}>{t('rules.readBy', 'Read the latest rules: {{read}} of {{total}} boarders', { read: summary.read, total: summary.total })}</Text>
          {summary.notYet.length > 0 && (
            <Text style={s.muted}>{t('rules.notYet', 'Not yet: {{names}}', { names: summary.notYet.join(', ') })}</Text>
          )}
        </View>
      )}

      {loaded && rules.length === 0 && (
        <Body>{isLandlord
          ? t('rules.noneLandlord', 'No rules yet. Add your first rule below.')
          : t('rules.none', 'Your landlord has not written house rules yet.')}</Body>
      )}

      {groups.map(g => (
        <View key={g.category} style={{ gap: 8 }}>
          <Text style={s.h}>{label(g.category)}</Text>
          {g.rules.map(r => {
            n += 1;
            return (
              <View key={r.id} style={[s.card, editing === r.id && s.editingCard]}>
                <View style={s.ruleRow}>
                  <Text style={s.num}>{n}.</Text>
                  <Text style={[s.bodyInk, { flex: 1 }]}>{r.body}</Text>
                </View>
                {isLandlord && (
                  <View style={s.actions}>
                    <Pressable accessibilityRole="button" hitSlop={8} style={s.tapRow} onPress={() => startEdit(r)}>
                      <Text style={s.link}>{t('rules.edit', 'Edit')}</Text>
                    </Pressable>
                    <Pressable accessibilityRole="button" hitSlop={8} style={s.tapRow} onPress={() => onRemove(r)}>
                      <Text style={s.danger}>{t('amen.remove', 'Remove')}</Text>
                    </Pressable>
                  </View>
                )}
              </View>
            );
          })}
        </View>
      ))}

      {role === 'boarder' && membership && rules.length > 0 && (
        unread
          ? <Button title={t('rules.iRead', "I've read the rules")} onPress={onRead} loading={busy} />
          : readAt ? <Text style={s.muted}>{t('rules.youRead', 'You read these on {{date}}.', { date: day(readAt) })}</Text> : null
      )}

      {isLandlord && (
        <>
          <Title>{editing ? t('rules.editTitle', 'Edit rule') : t('rules.addTitle', 'Add a rule')}</Title>
          <Text style={s.label}>{t('rules.category', 'Category')}</Text>
          <View style={s.chips}>
            {RULE_CATEGORIES.map(c => {
              const on = c === category;
              return (
                <Pressable key={c} accessibilityRole="button" accessibilityState={{ selected: on }}
                  onPress={() => setCategory(c)} style={[s.chip, on && s.chipOn]}>
                  <Text style={[s.chipT, on && { color: '#fff' }]}>{label(c)}</Text>
                </Pressable>
              );
            })}
          </View>
          <Field label={t('rules.ruleLabel', 'Rule')} value={text} multiline maxLength={MAX_RULE}
            placeholder={t('rules.placeholder', 'e.g. The gate closes at 11 PM.')}
            onChangeText={v => { setText(v); setError(null); }}
            style={{ minHeight: 96, paddingTop: 12, textAlignVertical: 'top' }} />
          <Text style={s.muted}>{text.trim().length}/{MAX_RULE}</Text>
          <ErrorText>{error}</ErrorText>
          <Button title={editing ? t('rules.saveEdit', 'Save changes') : t('rules.add', 'Add rule')} onPress={onSave} loading={busy} />
          {editing && <Button variant="ghost" title={t('cancel', 'Cancel')} onPress={stopEdit} />}
          <Body>{t('rules.note', 'Your boarders can read these rules in BaHAI, and Ask BaHAI uses them to answer questions. When you change them, your boarders are asked to read them again.')}</Body>
        </>
      )}
      {!isLandlord && <ErrorText>{error}</ErrorText>}

      <Button variant="ghost" title={t('auth.back', 'Back')} onPress={() => router.back()} />
    </Screen>
  );
}

const s = StyleSheet.create({
  house: { fontSize: 18, fontWeight: '600', color: colors.ink },
  h: { fontSize: 17, fontWeight: '700', color: colors.ink, marginTop: 8 },
  card: { backgroundColor: colors.surface, borderRadius: radius, padding: 16, gap: 6 },
  warnCard: { backgroundColor: colors.warnSoft },
  editingCard: { borderWidth: 1, borderColor: colors.accent },
  ruleRow: { flexDirection: 'row', gap: 8 },
  num: { fontSize: 16, fontWeight: '700', color: colors.accent, minWidth: 22 },
  bodyInk: { fontSize: 16, color: colors.ink, lineHeight: 22 },
  muted: { fontSize: 13, color: colors.muted },
  label: { fontSize: 14, fontWeight: '600', color: colors.ink },
  actions: { flexDirection: 'row', justifyContent: 'flex-end', gap: 20 },
  tapRow: { minHeight: 32, justifyContent: 'center' },
  link: { fontSize: 15, fontWeight: '500', color: colors.accent },
  danger: { fontSize: 15, fontWeight: '500', color: colors.warn },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  chip: { minHeight: 40, paddingHorizontal: 14, borderRadius: 99, borderWidth: 1, borderColor: colors.accent, justifyContent: 'center' },
  chipOn: { backgroundColor: colors.accent },
  chipT: { fontSize: 15, fontWeight: '500', color: colors.accent },
});
