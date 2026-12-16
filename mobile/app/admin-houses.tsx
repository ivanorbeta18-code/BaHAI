import { useCallback, useState } from 'react';
import { useFocusEffect, useLocalSearchParams, useRouter } from 'expo-router';
import { useTranslation } from 'react-i18next';
import { supabase } from '../src/lib/supabase';
import { Body, Button, ErrorText, Field, Screen, Title } from '../components/ui';
import { Card, CardTitle, Muted, SmallButton } from '../components/Card';
import { HousePicker } from '../components/HousePicker';

type House = { id: string; name: string; landlord_id: string; profiles: { name: string } | null };
type Landlord = { id: string; name: string };

export default function AdminHouses() {
  const { t } = useTranslation();
  const router = useRouter();
  const { landlord: preset } = useLocalSearchParams<{ landlord?: string }>();
  const [houses, setHouses] = useState<House[]>([]);
  const [counts, setCounts] = useState<Record<string, number>>({});
  const [landlords, setLandlords] = useState<Landlord[]>([]);
  const [landlordId, setLandlordId] = useState<string | null>(preset ?? null);
  const [name, setName] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [info, setInfo] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  const load = useCallback(async () => { // RLS: admins read every house, profile and membership.
    const h = await supabase.from('boarding_houses').select('id, name, landlord_id, profiles!landlord_id(name)').order('name');
    setHouses((h.data ?? []) as unknown as House[]);
    const m = await supabase.from('memberships').select('house_id').eq('status', 'active');
    const c: Record<string, number> = {};
    (m.data ?? []).forEach(r => { c[r.house_id] = (c[r.house_id] ?? 0) + 1; });
    setCounts(c);
    const l = await supabase.from('profiles').select('id, name').eq('role', 'landlord').order('name');
    // Deleted landlord accounts (migration 025) cannot get new houses. Skipped if the column is missing.
    const a = await supabase.from('profiles').select('id').eq('role', 'landlord').eq('active', false);
    const gone = new Set(a.error ? [] : ((a.data ?? []) as { id: string }[]).map(x => x.id));
    const list = ((l.data ?? []) as Landlord[]).filter(x => !gone.has(x.id));
    setLandlords(list);
    setLandlordId(cur => cur ?? list[0]?.id ?? null);
  }, []);
  useFocusEffect(useCallback(() => { load(); }, [load]));

  async function onCreate() {
    setError(null); setInfo(null);
    if (!landlordId) return setError(t('admin.noLandlords', 'Make a user a landlord first.'));
    if (name.trim().length < 2) return setError(t('admin.houseName', 'Enter the boarding house name.'));
    setLoading(true);
    const { error } = await supabase.rpc('admin_create_house', { p_landlord: landlordId, p_name: name.trim() });
    setLoading(false);
    if (error) return setError(t('admin.saveFail', 'Could not save. Try again.'));
    setName(''); setInfo(t('admin.houseMade', 'Boarding house created. The landlord can now invite boarders.'));
    load();
  }

  return (
    <Screen>
      <Title>{t('admin.houses', 'Boarding houses')}</Title>
      {houses.length === 0 && <Body>{t('admin.noHouses', 'No boarding houses yet.')}</Body>}
      {houses.map(h => (
        <Card key={h.id}>
          <CardTitle>{h.name}</CardTitle>
          <Muted>{t('home.landlord', 'Landlord')}: {h.profiles?.name ?? '—'}</Muted>
          <Muted>{t('home.boarders', 'Boarders')}: {counts[h.id] ?? 0}</Muted>
          <SmallButton title={t('pays.open', 'Payments and receipts')}
            onPress={() => router.push({ pathname: '/payments', params: { house: h.id } })} />
        </Card>
      ))}

      <Title>{t('admin.newHouse', 'Create boarding house')}</Title>
      {landlords.length === 0
        ? <Body>{t('admin.noLandlords', 'Make a user a landlord first.')}</Body>
        : <HousePicker houses={landlords} value={landlordId} onChange={setLandlordId} label={t('role.landlord', 'Landlord')} />}
      <Field label={t('admin.houseNameLabel', 'Boarding house name')} value={name} onChangeText={setName} autoCapitalize="words" />
      <ErrorText>{error}</ErrorText>
      {info ? <Body>{info}</Body> : null}
      <Button title={t('admin.create', 'Create')} onPress={onCreate} loading={loading} />
      <Button variant="ghost" title={t('auth.back', 'Back')} onPress={() => router.back()} />
    </Screen>
  );
}
