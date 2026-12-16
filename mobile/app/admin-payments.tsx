import { useCallback, useState } from 'react';
import { useFocusEffect, useLocalSearchParams, useRouter } from 'expo-router';
import { useTranslation } from 'react-i18next';
import { peso } from '../src/theme';
import { houseSummaries, monthDate, monthGroups, type AdminHouse, type AdminPay } from '../src/lib/admin-payments';
import { adminHouses, adminPays } from '../src/lib/admin-payments-api';
import { Body, Button, ErrorText, Screen, Title } from '../components/ui';
import { Card, CardTitle, Chip, Muted, Row, SmallButton } from '../components/Card';

// Admin (Feature 005): payments and receipts kept separate per boarding house.
// No ?house: every house with its own totals. With ?house=<id>: only that house's receipts, by month.
// RLS lets the admin read all houses, memberships and payments; this screen only reads.
export default function AdminPayments() {
  const { t, i18n } = useTranslation();
  const router = useRouter();
  const { house } = useLocalSearchParams<{ house?: string }>();
  const [houses, setHouses] = useState<AdminHouse[]>([]);
  const [pays, setPays] = useState<AdminPay[]>([]);
  const [loaded, setLoaded] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const locale = i18n.language === 'tl' ? 'fil-PH' : 'en-PH';

  const load = useCallback(async () => {
    setError(null);
    try {
      const [h, p] = await Promise.all([adminHouses(house), adminPays(house)]);
      setHouses(h); setPays(p); setLoaded(true);
    } catch { setError(t('admin.loadFail', 'Could not load. Try again.')); }
  }, [house, t]);
  useFocusEffect(useCallback(() => { load(); }, [load]));

  const date = (iso: string) => new Date(iso).toLocaleDateString(locale);
  const month = (key: string) => monthDate(key).toLocaleDateString(locale, { month: 'long', year: 'numeric' });
  const receipts = (n: number) => n === 1 ? t('pays.oneReceipt', '1 receipt') : t('pays.receipts', '{{count}} receipts', { count: n });

  // One house: its receipts only, grouped by month.
  if (house) {
    const h = houseSummaries(houses, pays)[0];
    return (
      <Screen>
        <Title>{h?.name ?? t('pays.title', 'Payments by boarding house')}</Title>
        <ErrorText>{error}</ErrorText>
        {h && (
          <Card>
            <Muted>{t('home.landlord', 'Landlord')}: {h.landlord_name ?? '—'}</Muted>
            <CardTitle>{peso(h.total)}</CardTitle>
            <Muted>{receipts(h.count)}{h.waiting ? ` · ${t('pays.waiting', '{{count}} waiting for the boarder', { count: h.waiting })}` : ''}</Muted>
          </Card>
        )}
        {loaded && !error && !h && <Body>{t('pays.noHouse', 'This boarding house was not found.')}</Body>}
        {loaded && h && pays.length === 0 && <Body>{t('pays.none', 'No payments recorded for this boarding house yet.')}</Body>}
        {monthGroups(pays).map(g => (
          <Card key={g.month}>
            <Row>
              <CardTitle>{month(g.month)}</CardTitle>
              <Muted>{peso(g.total)}</Muted>
            </Row>
            {g.pays.map(p => (
              <SmallButton key={p.id}
                title={`${date(p.paid_at)} · ${p.boarder_name || '—'}${p.moved_out ? ` (${t('pays.movedOut', 'moved out')})` : ''} · ${peso(p.amount_centavos)}${p.status === 'pending' ? ` · ${t('pays.pending', 'not yet confirmed')}` : ''}`}
                onPress={() => router.push({ pathname: '/receipt', params: { id: p.id } })} />
            ))}
          </Card>
        ))}
        <Button variant="ghost" title={t('auth.back', 'Back')} onPress={() => router.back()} />
      </Screen>
    );
  }

  // Every house, each with its own totals.
  const list = houseSummaries(houses, pays);
  return (
    <Screen>
      <Title>{t('pays.title', 'Payments by boarding house')}</Title>
      <Body>{t('pays.note', 'Each boarding house keeps its own payments and receipts. Open a house to see its receipts by month.')}</Body>
      <ErrorText>{error}</ErrorText>
      {loaded && list.length === 0 && <Body>{t('admin.noHouses', 'No boarding houses yet.')}</Body>}
      {list.map(h => (
        <Card key={h.id} onPress={() => router.push({ pathname: '/admin-payments', params: { house: h.id } })}>
          <CardTitle>{h.name}</CardTitle>
          <Muted>{t('home.landlord', 'Landlord')}: {h.landlord_name ?? '—'}</Muted>
          <Row>
            <Body>{peso(h.total)}</Body>
            <Muted>{receipts(h.count)}{h.latest ? ` · ${t('pays.latest', 'latest {{date}}', { date: date(h.latest) })}` : ''}</Muted>
          </Row>
          {h.waiting > 0 && <Chip tone="warn" label={t('pays.waiting', '{{count}} waiting for the boarder', { count: h.waiting })} />}
        </Card>
      ))}
      <Button variant="ghost" title={t('auth.back', 'Back')} onPress={() => router.back()} />
    </Screen>
  );
}
