import { Fragment, useEffect, useState } from 'react';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useTranslation } from 'react-i18next';
import { supabase } from '../src/lib/supabase';
import { peso } from '../src/theme';
import { notifyAmendment } from '../src/lib/notify';
import { Body, Button, ErrorText, Field, Screen, Title } from '../components/ui';

type Line = { label: string; amount: string };

export default function Amend() {
  const { t } = useTranslation();
  const router = useRouter();
  const { id } = useLocalSearchParams<{ id: string }>();
  const [lines, setLines] = useState<Line[]>([]);
  const [oldTotal, setOldTotal] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  useEffect(() => { (async () => {
    const { data } = await supabase.from('receipt_items').select('label, amount_centavos').eq('payment_id', id);
    const rows = data ?? [];
    setLines(rows.map(r => ({ label: r.label, amount: (r.amount_centavos / 100).toString() })));
    setOldTotal(rows.reduce((a, r) => a + r.amount_centavos, 0));
  })(); }, [id]);

  const toCentavos = (v: string) => Math.round(parseFloat(v) * 100);
  const total = lines.reduce((a, l) => a + (toCentavos(l.amount) > 0 ? toCentavos(l.amount) : 0), 0);
  const setLine = (i: number, patch: Partial<Line>) =>
    setLines(ls => ls.map((l, k) => (k === i ? { ...l, ...patch } : l)));

  async function onSave() {
    setError(null);
    const items = lines.map(l => ({ label: l.label.trim(), amount_centavos: toCentavos(l.amount) }));
    if (items.some(i => !i.label || !(i.amount_centavos > 0)))
      return setError(t('record.badItem', 'Every item needs a name and an amount above zero.'));
    setLoading(true);
    const { error } = await supabase.rpc('amend_payment', { p_id: id, p_items: items });
    setLoading(false);
    if (error) {
      const m = error.message ?? '';
      if (m.includes('no_change')) return setError(t('amend.noChange', 'The total is the same. Change an amount to make a correction.'));
      if (m.includes('partial_not_accepted')) return setError(t('record.partial', 'This house does not accept partial payments.'));
      if (m.includes('advance_not_accepted')) return setError(t('record.advance', 'This house does not accept advance payments.'));
      return setError(t('amend.fail', 'Could not save the correction. Please try again.'));
    }
    notifyAmendment(id); // instant push to the boarder; the daily cron is the fallback
    router.back();
  }

  return (
    <Screen>
      <Title>{t('amend.title', 'Correct this payment')}</Title>
      <Body>{t('amend.note', 'The old amount stays in the history and the boarder is asked to confirm the new one.')}</Body>
      {lines.map((l, i) => (
        <Fragment key={i}>
          <Field label={t('record.item', 'Item')} value={l.label}
            onChangeText={v => setLine(i, { label: v })} autoCapitalize="sentences" />
          <Field label={t('record.amount', 'Amount (₱)')} value={l.amount}
            onChangeText={v => setLine(i, { amount: v })} keyboardType="decimal-pad" />
        </Fragment>
      ))}
      <Button variant="ghost" title={t('record.add', '+ Add item')}
        onPress={() => setLines(ls => [...ls, { label: '', amount: '' }])} />
      <Body>{t('before')}: {peso(oldTotal)}   {t('now')}: {peso(total)}</Body>
      <ErrorText>{error}</ErrorText>
      <Button title={t('amend.save', 'Save correction')} onPress={onSave} loading={loading} />
      <Button variant="ghost" title={t('auth.back', 'Back')} onPress={() => router.back()} />
    </Screen>
  );
}