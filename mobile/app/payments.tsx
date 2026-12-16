import { useCallback, useState } from 'react';
import { useFocusEffect, useLocalSearchParams, useRouter } from 'expo-router';
import { useTranslation } from 'react-i18next';
import { supabase } from '../src/lib/supabase';
import { peso } from '../src/theme';
import { houseSummaries, monthDate, monthGroups, splitCurrentPast,
  type AdminHouse, type AdminPay, type HouseSummary } from '../src/lib/house-payments';
import { currentHouseIds, listHouses, listPays } from '../src/lib/house-payments-api';
import { Body, Button, ErrorText, Screen, Title } from '../components/ui';
import { Card, CardTitle, Chip, Muted, Row, SmallButton } from '../components/Card';

// Feature 005: payments and receipts kept separate per boarding house, for admin, landlords and boarders.
// No ?house: every house this person can see, current houses first, then past ones, each with its own totals.
// With ?house=<id>: only that house's receipts, by month. RLS decides what each role may read; this screen only reads.
export default function Payments() {
  const { t, i18n } = useTranslation();
  const router = useRouter();
  const { house } = useLocalSearchParams<{ house?: string }>();
  const [role, setRole] = useState<string | null>(null);
  const [houses, setHouses] = useState<AdminHouse[]>([]);
  const [pays, setPays] = useState<AdminPay[]>([]);
  const [current, setCurrent] = useState<string[]>([]);
  const [loaded, setLoaded] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const locale = i18n.language === 'tl' ? 'fil-PH' : 'en-PH';

  const load = useCallback(async () => {
    setError(null);
    try {
      const { data: u } = await supabase.auth.getUser();
      if (!u.user) return;
      const r = await supabase.from('profiles').select('role').eq('id', u.user.id).single();
      const myRole = r.data?.role ?? 'boarder';
      const [h, p, c] = await Promise.all([listHouses(house), listPays(house), myRole === 'admin' ? null : currentHouseIds(u.user.id)]);
      setRole(myRole); setHouses(h); setPays(p);
      setCurrent(c ?? h.map(x => x.id)); // admin: every house is current
      setLoaded(true);
    } catch { setError(t('admin.loadFail', 'Could not load. Try again.')); }
  }, [house, t]);
  useFocusEffect(useCallback(() => { load(); }, [load]));

  const date = (iso: string) => new Date(iso).toLocaleDateString(locale);
  const month = (key: string) => monthDate(key).toLocaleDateString(locale, { month: 'long', year: 'numeric' });
  const receipts = (n: number) => n === 1 ? t('pays.oneReceipt', '1 receipt') : t('pays.receipts', '{{count}} receipts', { count: n });
  const isBoarder = role === 'boarder';
  const showLandlord = role !== 'landlord'; // a landlord does not need their own name on every card

  // One house: its receipts only, grouped by month.
  if (house) {
    const h = houseSummaries(houses, pays)[0];
    const isPast = !!h && !current.includes(h.id);
    return (
      <Screen>
        <Title>{h?.name ?? t('pays.title', 'Payments by boarding house')}</Title>
        <ErrorText>{error}</ErrorText>
        {h && (
          <Card>
            {isPast && <Chip tone="plain" label={t('pays.pastOne', 'Past boarding house')} />}
            {showLandlord && <Muted>{t('home.landlord', 'Landlord')}: {h.landlord_name ?? '—'}</Muted>}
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
            {g.pays.map(p => {
              const who = isBoarder ? '' : ` · ${p.boarder_name || '—'}${p.moved_out ? ` (${t('pays.movedOut', 'moved out')})` : ''}`;
              const wait = p.status === 'pending' ? ` · ${t('pays.pending', 'not yet confirmed')}` : '';
              return (
                <SmallButton key={p.id} title={`${date(p.paid_at)}${who} · ${peso(p.amount_centavos)}${wait}`}
                  onPress={() => router.push({ pathname: '/receipt', params: { id: p.id } })} />
              );
            })}
          </Card>
        ))}
        <Button variant="ghost" title={t('auth.back', 'Back')} onPress={() => router.back()} />
      </Screen>
    );
  }

  // Every house, current ones first, each with its own totals.
  const all = houseSummaries(houses, pays);
  const { current: cur, past } = splitCurrentPast(all, current);
  const card = (h: HouseSummary) => (
    <Card key={h.id} onPress={() => router.push({ pathname: '/payments', params: { house: h.id } })}>
      <CardTitle>{h.name}</CardTitle>
      {showLandlord && <Muted>{t('home.landlord', 'Landlord')}: {h.landlord_name ?? '—'}</Muted>}
      <Row>
        <Body>{peso(h.total)}</Body>
        <Muted>{receipts(h.count)}{h.latest ? ` · ${t('pays.latest', 'latest {{date}}', { date: date(h.latest) })}` : ''}</Muted>
      </Row>
      {h.waiting > 0 && <Chip tone="warn" label={t('pays.waiting', '{{count}} waiting for the boarder', { count: h.waiting })} />}
    </Card>
  );
  return (
    <Screen>
      <Title>{t('pays.title', 'Payments by boarding house')}</Title>
      <Body>{t('pays.note', 'Each boarding house keeps its own payments and receipts. Open a house to see its receipts by month.')}</Body>
      <ErrorText>{error}</ErrorText>
      {loaded && all.length === 0 && <Body>{t('admin.noHouses', 'No boarding houses yet.')}</Body>}
      {past.length > 0 && cur.length > 0 && <CardTitle>{t('pays.current', 'Current boarding houses')}</CardTitle>}
      {cur.map(card)}
      {past.length > 0 && <CardTitle>{t('pays.past', 'Past boarding houses')}</CardTitle>}
      {past.map(card)}
      <Button variant="ghost" title={t('auth.back', 'Back')} onPress={() => router.back()} />
    </Screen>
  );
}
