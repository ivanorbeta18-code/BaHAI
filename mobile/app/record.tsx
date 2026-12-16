import { Fragment, useState } from 'react';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useTranslation } from 'react-i18next';
import { supabase } from '../src/lib/supabase';
import { peso } from '../src/theme';
import { buildItems, centavosToInput, totalOf } from '../src/lib/money';
import { notifyPayment } from '../src/lib/notify';
import { Body, Button, ErrorText, Field, Screen, Title } from '../components/ui';

type Line = { label: string; amount: string };

export default function Record() {
  const { t } = useTranslation();
  const router = useRouter();
  const { membership, fee = '0', name = '' } =
    useLocalSearchParams<{ membership: string; fee?: string; name?: string }>();
  const [lines, setLines] = useState<Line[]>([
    { label: t('record.rent', 'Monthly rent'), amount: centavosToInput(Number(fee)) },
  ]);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  const total = totalOf(lines.map(l => l.amount));

  const setLine = (i: number, patch: Partial<Line>) =>
    setLines(ls => ls.map((l, k) => (k === i ? { ...l, ...patch } : l)));

  async function onSave() {
    setError(null);
    const built = buildItems(lines);
    if (!built.ok)
      return setError(t('record.badItem', 'Every item needs a name and an amount above zero.'));
    const items = built.items;
    setLoading(true);
    const { data, error } = await supabase.rpc('record_payment', { p_membership: membership, p_items: items });
    setLoading(false);
    if (error) {
      const m = error.message ?? '';
      if (m.includes('partial_not_accepted'))
        return setError(t('record.partial', 'This house does not accept partial payments.'));
      if (m.includes('advance_not_accepted'))
        return setError(t('record.advance', 'This house does not accept advance payments.'));
      return setError(t('record.fail', 'Could not record the payment. Please try again.'));
    }
    notifyPayment(data as string); // push to the boarder; doesn't hold up the receipt
    router.replace({ pathname: '/receipt', params: { id: data as string } });
  }

  return (
    <Screen>
      <Title>{t('record.title', 'Record a payment')}</Title>
      {name ? <Body>{name}</Body> : null}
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
      <Body>{t('record.total', 'Total')}: {peso(total)}</Body>
      <ErrorText>{error}</ErrorText>
      <Button title={t('record.save', 'Save and show receipt')} onPress={onSave} loading={loading} />
      <Button variant="ghost" title={t('auth.back', 'Back')} onPress={() => router.back()} />
    </Screen>
  );
}